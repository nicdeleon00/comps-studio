import SwiftUI
import Security

struct MemberSession: Codable {
    struct User: Codable { let id: String; let email: String }
    var access_token: String
    var refresh_token: String
    var expires_at: Double
    var user: User

    static var key: [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.comps.studio",
         kSecAttrAccount as String:"active-member"]
    }
    static func current() -> Self? {
        var query = key
        query[kSecReturnData as String] = true
        var raw: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary,&raw) == errSecSuccess,let data = raw as? Data else { return nil }
        return try? JSONDecoder().decode(Self.self,from:data)
    }
    func persist() throws {
        let data = try JSONEncoder().encode(self)
        let fields = [kSecValueData as String:data as Any,
                      kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly as Any]
        var result = SecItemUpdate(Self.key as CFDictionary,fields as CFDictionary)
        if result == errSecItemNotFound {
            result = SecItemAdd(Self.key.merging(fields){_,b in b} as CFDictionary,nil)
        }
        if result != errSecSuccess { throw AccountError("Unlock your phone to store this session.") }
    }
    static func forget() throws {
        let result = SecItemDelete(key as CFDictionary)
        if result != errSecSuccess && result != errSecItemNotFound { throw AccountError("Couldn’t remove the session.") }
    }
}

struct PublicCard: Codable,Identifiable {
    let id:String
    let product:Int
    let variant:String
    let binder:String
    let condition:String
    let grade:String
    var summary:String { "\(binder) · \(variant) · \(grade.isEmpty ? condition : grade)" }
}
struct Contact: Codable,Identifiable {
    var id:String {code}
    let code:String
    let status:String
    let cards:[PublicCard]
}
struct Proposal: Codable,Identifiable {
    let id:String
    let code:String
    let outgoing:Bool
    let stage:String
    let confirmed:Bool
    let giving,receiving:[PublicCard]?
    let give:PublicCard
    let take:PublicCard
}
struct MemberLibrary: Codable {
    var rev:Int
    var code:String
    var shared:[String]
    var friends:[Contact]
    var trades:[Proposal]
    var marks:[PortfolioMark]?
    var book:Book
    var pending:String?
    var path:URL { URL.applicationSupportDirectory.appending(path:"library-"+code+".json") }
    func persist() throws {
        try FileManager.default.createDirectory(at:URL.applicationSupportDirectory,withIntermediateDirectories:true)
        try JSONEncoder().encode(self).write(to:path,options:[.atomic,.completeFileProtection])
    }
}
struct AccountError: LocalizedError {
    let message:String
    init(_ text:String) {message=text}
    var errorDescription:String? {message}
}
enum MemberAPI {
    static let base="https://fnjndkycbkfbzosqqswa.supabase.co"
    static let publishable="sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp"
    static let registration=true
    static let client=URLSession(configuration:.ephemeral)
    static func post(_ path:String,body:[String:Any],token:String?=nil) async throws -> Data {
        var request=URLRequest(url:URL(string:base+path)!,timeoutInterval:20)
        request.httpMethod="POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue(publishable,forHTTPHeaderField:"apikey")
        if let token { request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization") }
        request.httpBody=try JSONSerialization.data(withJSONObject:body)
        let (bytes,response)=try await client.data(for:request)
        guard let http=response as? HTTPURLResponse,(200...299).contains(http.statusCode) else {
            let error=(try? JSONSerialization.jsonObject(with:bytes)) as? [String:Any]
            let msg=(error?["message"] ?? error?["msg"] ?? error?["error_description"]) as? String
            throw AccountError(msg ?? "Couldn’t reach your account. Try signing in again.")
        }
        return bytes
    }
    static func run(_ session:MemberSession,_ action:String,_ args:[String:Any]=[:]) async throws -> MemberLibrary {
        let data=try await post("/rest/v1/rpc/studio_run",body:["action":action,"args":args.merging(["multi":true]){_,new in new}],token:session.access_token)
        let value=try JSONDecoder().decode(MemberLibrary.self,from:data)
        _ = try Book.decode(JSONEncoder().encode(value.book))
        return value
    }
}

extension Store {
    func resumeAccount() async {
        guard let session=MemberSession.current() else { return }
        do {
            if let code=UserDefaults.standard.string(forKey:"member."+session.user.id),
               code.range(of:"^[A-F0-9]{12}$",options:.regularExpression) != nil {
                let path=URL.applicationSupportDirectory.appending(path:"library-"+code+".json")
                if FileManager.default.fileExists(atPath:path.path){
                    let saved=try JSONDecoder().decode(MemberLibrary.self,from:Data(contentsOf:path))
                    _ = try Book.decode(JSONEncoder().encode(saved.book))
                    member=session; onlineBook=saved; book=saved.book
                    await syncAccount()
                    return
                }
            }
            try await openMember(session)
        } catch { cloudMessage=error.localizedDescription }
    }
    func openMember(_ session:MemberSession) async throws {
        let live=try await MemberAPI.run(session,"read")
        if let old=onlineBook,old.pending != nil,old.code != live.code {throw AccountError("Sync pending changes with the same account first.")}
        var next=live
        if FileManager.default.fileExists(atPath:live.path.path){
            let previous=try JSONDecoder().decode(MemberLibrary.self,from:Data(contentsOf:live.path))
            if previous.pending != nil {next=previous}
        }
        try session.persist()
        try next.persist()
        UserDefaults.standard.set(next.code,forKey:"member."+session.user.id)
        member=session; onlineBook=next; book=next.book; cloudMessage=""; conflict=nil
    }
    func authenticate(_ email:String,_ password:String,create:Bool) async {
        guard !syncing else {return}
        syncing=true; defer {syncing=false}
        do {
            if create && !MemberAPI.registration {throw AccountError("Registration is paused.")}
            if create && password.count < 12 {throw AccountError("Choose a password with at least 12 characters.")}
            let data=try await MemberAPI.post(create ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password",
                body:["email":email.trimmingCharacters(in:.whitespacesAndNewlines),"password":password])
            if create && (try? JSONDecoder().decode(MemberSession.self,from:data)) == nil {
                cloudMessage="Confirm your email and sign in.";return
            }
            try await openMember(JSONDecoder().decode(MemberSession.self,from:data))
        } catch { cloudMessage=error.localizedDescription }
    }
    func signOut() {
        guard let session=member,let library=onlineBook,library.pending==nil,!syncing else{return}
        do {
            try MemberSession.forget()
            if FileManager.default.fileExists(atPath:library.path.path){try? FileManager.default.removeItem(at:library.path)}
            UserDefaults.standard.removeObject(forKey:"member."+session.user.id)
            member=nil;onlineBook=nil;conflict=nil;cloudMessage="";tray=[]
            book=Book()
            if FileManager.default.fileExists(atPath:path.path){book=try Book.decode(Data(contentsOf:path))}
            Task { await StockAlerts.shared.signOut(session); _ = try? await MemberAPI.post("/auth/v1/logout?scope=local",body:[:],token:session.access_token) }
        } catch {failure=error.localizedDescription}
    }
    func resolveAccount(useLocal:Bool) {
        guard var choice=conflict else{return}
        if useLocal {choice.book=book;choice.pending=UUID().uuidString}
        do {
            try choice.persist()
            onlineBook=choice;book=choice.book;conflict=nil
            Task {await syncAccount()}
        } catch {failure=error.localizedDescription}
    }
    func syncAccount(_ action:String="read",_ args:[String:Any]=[:]) async {
        guard var session=member,let start=onlineBook,!syncing,conflict==nil else{return}
        if action != "read" && start.pending != nil {cloudMessage="Sync pending edits first.";return}
        syncing=true
        defer {syncing=false}
        do {
            if session.expires_at < Date().timeIntervalSince1970+90 {
                let data=try await MemberAPI.post("/auth/v1/token?grant_type=refresh_token",body:["refresh_token":session.refresh_token])
                session=try JSONDecoder().decode(MemberSession.self,from:data)
                try session.persist();member=session
            }
            var live:MemberLibrary
            do {
                if let id=start.pending {
                    let body=try JSONSerialization.jsonObject(with:JSONEncoder().encode(start.book))
                    live=try await MemberAPI.run(session,"save",["op":id,"rev":start.rev,"book":body])
                } else {live=try await MemberAPI.run(session,action,args)}
            } catch let error as AccountError where error.message=="Version conflict" {
                conflict=try await MemberAPI.run(session,"read")
                cloudMessage="Both copies changed. Review in Settings."
                return
            }
            if let latest=onlineBook,latest.pending != start.pending {
                guard live.rev == start.rev+(start.pending==nil ? 0 : 1) else {
                    conflict=live;cloudMessage="Both copies changed.";return
                }
                live.book=latest.book; live.pending=latest.pending
            }
            try live.persist()
            onlineBook=live; book=live.book;cloudMessage=""
        } catch {cloudMessage=error.localizedDescription}
    }
}
