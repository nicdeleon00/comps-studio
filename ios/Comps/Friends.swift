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
                let giving=offer.giving ?? [offer.give]
                let receiving=offer.receiving ?? [offer.take]
                ForEach(offer.outgoing ? giving : receiving){c in card(c,"Give")}
                ForEach(offer.outgoing ? receiving : giving){c in card(c,"Receive")}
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
                Text(usd(c.tradePrice(item))).monospacedDigit()
            }
        }else{Text("Unknown product").foregroundStyle(.red)}
    }
}


extension PublicCard {
    func tradePrice(_ item:Item)->Int? {
        guard condition != "Graded",let v=item.variants.first(where:{$0.id==variant}) else{return nil}
        return ["NM","Sealed"].contains(condition) ? v.market : v.conditions[condition]
    }
}
struct FriendBinder:View {
    @EnvironmentObject private var store:Store
    let code:String
    @State private var give=Set<String>()
    @State private var take=Set<String>()
    @State private var receive=false
    @State private var query=""
    @State private var sent=false
    private func price(_ cards:[PublicCard],_ ids:Set<String>)->Int? {
        let values=cards.filter{ids.contains($0.id)}.compactMap{c in store.catalog.items[c.product].flatMap{c.tradePrice($0)}}
        return values.count==ids.count ? values.reduce(0,+) : nil
    }
    private func choices(_ cards:[PublicCard],_ selection:Binding<Set<String>>)->some View{
        let matches=cards.filter{c in query.isEmpty || store.catalog.items[c.product]?.key.localizedCaseInsensitiveContains(query)==true || c.summary.localizedCaseInsensitiveContains(query)}
        return Section {
            if matches.isEmpty{Text(cards.isEmpty ? "No shared cards. Check binder sharing in Account & friends." : "No matches.")}
            ForEach(matches){c in
                if let item=store.catalog.items[c.product] {
                    let active=selection.wrappedValue.contains(c.id)
                    Button {
                        var next=selection.wrappedValue
                        if active {next.remove(c.id)} else if next.count<20 {next.insert(c.id)}
                        selection.wrappedValue=next
                        sent=false
                    } label:{
                        HStack {
                            ItemRow(item:item,note:c.summary,value:usd(c.tradePrice(item)))
                            Image(systemName:active ? "checkmark.circle.fill" : "circle").foregroundStyle(active ? Color.ember : Color.secondary)
                        }
                    }.buttonStyle(.plain)
                }
            }
        } header:{Text("Shared holdings · one copy per selection")}
    }
    var body:some View {
        List {
            if let snap=store.onlineBook,let friend=snap.friends.first(where:{$0.code==code && $0.status=="friends"}){
                let mine=snap.book.lots.filter{snap.shared.contains($0.binder) && $0.count>0}.map{
                    PublicCard(id:$0.id,product:$0.product,variant:$0.variant,binder:$0.binder,condition:$0.condition,grade:$0.grade)
                }
                Section{
                    LabeledContent("You give · \(give.count)",value:usd(price(mine,give)))
                    LabeledContent("You receive · \(take.count)",value:usd(price(friend.cards,take)))
                    if let a=price(mine,give),let b=price(friend.cards,take),!give.isEmpty,!take.isEmpty {
                        Text(a==b ? "Even trade" : usd(abs(a-b))+(a>b ? " more going out" : " more coming in")).font(.headline)
                    }
                    if !give.isEmpty || !take.isEmpty {
                        ForEach(mine.filter{give.contains($0.id)}){c in Text("− "+(store.catalog.items[c.product]?.name ?? c.id)+" · "+c.summary).font(.caption)}
                        ForEach(friend.cards.filter{take.contains($0.id)}){c in Text("+ "+(store.catalog.items[c.product]?.name ?? c.id)+" · "+c.summary).font(.caption)}
                    }
                    Button("Send offer to "+code) {
                        let op=UUID().uuidString
                        let args:[String:Any]=["code":code,"giving":give.sorted(),"receiving":take.sorted(),"op":op]
                        Task {
                            await store.syncAccount("propose",args)
                            if store.onlineBook?.trades.contains(where:{$0.id.lowercased()==op.lowercased()})==true {
                                give=[];take=[];sent=true
                            }
                        }
                    }.disabled(give.isEmpty || take.isEmpty || store.syncing || snap.pending != nil || store.conflict != nil)
                    if sent {Text("Offer sent").foregroundStyle(Color.gain)}
                    if !store.cloudMessage.isEmpty {Text(store.cloudMessage)}
                }
                Picker("Choose a side",selection:$receive){Text("You give").tag(false);Text("You receive").tag(true)}
                    .pickerStyle(.segmented).onChange(of:receive){query=""}
                if receive {choices(friend.cards,$take)}else{choices(mine,$give)}
            }else{Text("Binder unavailable")}
        }.navigationTitle("Build offer").searchable(text:$query,prompt:"Search shared cards")
    }
}
