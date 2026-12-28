import SwiftUI
import UniformTypeIdentifiers

struct AccountScreen:View {
    @EnvironmentObject private var store:Store
    @State private var email=""
    @State private var password=""
    @State private var code=""
    @State private var creating=false
    @State private var reauth=false
    @State private var replace=false
    @State private var importing=false
    @State private var export=false
    @State private var backup=Book()
    @State private var local:Book?
    @State private var confirm:Proposal?
    private func run(_ action:String,_ args:[String:String]){
        Task {await store.syncAccount(action,args)}
    }
    var body:some View {
        Form {
            if let snap=store.onlineBook,let session=store.member {
                Section {
                    Text(session.user.email)
                    LabeledContent("Friend code") {
                        Text(snap.code).font(.system(.body,design:.monospaced)).textSelection(.enabled)
                    }
                    ShareLink(item:snap.code) { Label("Share friend code",systemImage:"square.and.arrow.up") }
                    Button(snap.pending==nil ? "Refresh account" : "Sync pending edits") {run("read",[:])}
                    if snap.rev==0,let local,!local.lots.isEmpty || !local.sales.isEmpty || !local.watch.isEmpty {
                        Button("Copy on-device library") {importing=true}
                    }
                    if let remote=store.conflict {
                        Text("Both copies changed. This phone has \(store.book.lots.count) entries and the server has \(remote.book.lots.count). Export before choosing.")
                        Button("Back up phone copy"){backup=store.book;export=true}
                        Button("Back up online copy"){backup=remote.book;export=true}
                        Button("Choose a copy"){replace=true}
                    }
                }.disabled(store.syncing)
                Group {
                    Section("Friends"){
                        TextField("Friend code",text:$code).textInputAutocapitalization(.characters).autocorrectionDisabled()
                        Button("Request friendship"){run("request",["code":code]);code=""}.disabled(code.count != 12)
                        ForEach(snap.friends) { friend in
                            HStack {
                                if friend.status=="friends" {
                                    NavigationLink(friend.code){FriendBinder(code:friend.code)}
                                } else {
                                    Text(friend.code).font(.caption.monospaced())
                                    Spacer()
                                    if friend.status=="received" {Button("Accept"){run("approve",["code":friend.code])}}
                                    else {Text("Sent").foregroundStyle(.secondary)}
                                }
                            }.swipeActions {
                                Button("Remove",role:.destructive){run("remove",["code":friend.code])}
                            }
                        }
                    }
                    sharing(snap)
                    proposals(snap)
                }.disabled(store.syncing || snap.pending != nil || store.conflict != nil)
                Section {
                    Button("Refresh sign-in"){reauth.toggle()}
                    Button("Sign out",role:.destructive){store.signOut()}.disabled(snap.pending != nil)
                }.disabled(store.syncing)
            }
            if store.member==nil || reauth {
                Section {
                    TextField("Email",text:$email).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .textContentType(.username).keyboardType(.emailAddress)
                    SecureField("Password",text:$password).textContentType(creating ? .newPassword : .password)
                    Button(creating ? "Create account" : "Sign in") {
                        Task {await store.authenticate(email,password,create:creating);password="";reauth=false}
                    }.disabled(store.syncing || email.isEmpty || password.isEmpty)
                    if MemberAPI.registration && store.member == nil {Button(creating ? "Already a member?" : "Register"){creating.toggle()}.disabled(store.syncing)}
                } footer:{
                    Text(creating ? "Use your own email and save a password of at least 12 characters. Email verification and password resets are unavailable during this trial." : "Your offline library stays separate.")
                }
            }
            if !store.cloudMessage.isEmpty {Text(store.cloudMessage).foregroundStyle(.secondary)}
        }
        .navigationTitle("Account & friends")
        .task {if let data=try? Data(contentsOf:store.path){local=try? Book.decode(data)}}
        .fileExporter(isPresented:$export,document:Backup(backup),contentType:.json,defaultFilename:"comps-backup"){result in
            if case .failure = result {store.cloudMessage="Export failed."}
        }
        .confirmationDialog("Choose the library to keep. This replaces the other copy.",isPresented:$replace,titleVisibility:.visible){
            Button("Keep phone"){store.resolveAccount(useLocal:true)}
            Button("Keep online"){store.resolveAccount(useLocal:false)}
        }
        .confirmationDialog("Copy \(local?.lots.count ?? 0) entries, \(local?.watch.count ?? 0) targets and \(local?.sales.count ?? 0) sales to the empty account?",isPresented:$importing,titleVisibility:.visible){
            Button("Copy library"){if let local,store.onlineBook?.rev==0 {store.change{$0=local}}}
        }
        .confirmationDialog("Have you physically exchanged these cards? Both libraries change when both people confirm.",isPresented:Binding(get:{confirm != nil},set:{if !$0 {confirm=nil}}),titleVisibility:.visible,presenting:confirm){offer in
            Button("Confirm exchange"){run("confirm",["id":offer.id])}
        }
    }
    func sharing(_ snap:MemberLibrary)->some View {
        Section {
            ForEach(Set(snap.book.lots.map(\.binder)+snap.shared).sorted(),id:\.self){name in
                Toggle(name,isOn:Binding(get:{snap.shared.contains(name)},set:{enable in
                    let names=enable ? snap.shared+[name] : snap.shared.filter{$0 != name}
                    Task {await store.syncAccount("share",["binders":names])}
                }))
            }
        } header:{Text("Shared binders")} footer:{Text("Approved friends see these cards and their condition. Purchase costs and sales stay private.")}
    }
    @ViewBuilder func proposals(_ snap:MemberLibrary)->some View {
        ForEach(snap.trades){offer in
            Section(offer.code+" · "+offer.stage){
                card(offer.outgoing ? offer.give : offer.take,"Give")
                card(offer.outgoing ? offer.take : offer.give,"Receive")
                if offer.stage=="proposed" && !offer.outgoing {Button("Accept proposal"){run("accept",["id":offer.id])}}
                if offer.stage=="accepted" {
                    if offer.confirmed {Text("Waiting for friend")}
                    else {Button("Confirm exchange"){confirm=offer}}
                }
                if ["proposed","accepted"].contains(offer.stage){
                    Button("Cancel offer",role:.destructive){run("cancel",["id":offer.id])}
                }
            }
        }
    }
    @ViewBuilder func card(_ c:PublicCard,_ word:String)->some View{
        if let item=store.catalog.items[c.product]{
            HStack {
                Art(item:item).frame(width:42)
                VStack(alignment:.leading){Text(word+" · "+item.name);Text(item.caption+" · "+c.summary).font(.caption)}
                Spacer()
                Text(usd(item.variants.first{$0.id==c.variant}?.market)).monospacedDigit()
            }
        }else{Text("Unknown product").foregroundStyle(.red)}
    }
}

struct FriendBinder:View {
    @EnvironmentObject private var store:Store
    let code:String
    @State private var give=""
    @State private var take=""
    var body:some View {
        List {
            if let snap=store.onlineBook,let friend=snap.friends.first(where:{$0.code==code && $0.status=="friends"}){
                let mine=snap.book.lots.filter{snap.shared.contains($0.binder)}
                Section("Choose one card to receive"){
                    ForEach(friend.cards){card in
                        if let item=store.catalog.items[card.product]{
                            Button {take=card.id} label:{
                                HStack {
                                    Art(item:item).frame(width:46)
                                    VStack(alignment:.leading){
                                        Text(item.name)
                                        Text(item.caption+" · "+card.summary).font(.caption)
                                        Text(usd(item.variants.first{$0.id==card.variant}?.market))
                                    }
                                    if take==card.id {Image(systemName:"checkmark.circle.fill")}
                                }
                            }.buttonStyle(.plain)
                        }
                    }
                }
                Section("Offer one of your shared cards"){
                    Picker("Give",selection:$give){
                        Text("Select").tag("")
                        ForEach(mine){lot in
                            if let card=store.catalog.items[lot.product]{
                                Text(card.name+" · "+lot.variant+" · "+lot.info+" · "+usd(card.variants.first{$0.id==lot.variant}?.market)).tag(lot.id)
                            }
                        }
                    }
                    Button("Send proposal"){
                        let args=["code":code,"give":give,"take":take,"op":UUID().uuidString]
                        Task {await store.syncAccount("propose",args)}
                        give="";take=""
                    }.disabled(take.isEmpty || give.isEmpty || store.syncing || snap.pending != nil)
                }
                if !store.cloudMessage.isEmpty {Text(store.cloudMessage)}
            } else {Text("Binder unavailable")}
        }.navigationTitle(code)
    }
}
