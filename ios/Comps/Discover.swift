import BackgroundTasks
import SwiftUI
import Charts
import CoreLocation
import UserNotifications

private struct Stripes: View {
    var body: some View {
        HStack(spacing:2) {
            ForEach(0..<3,id:\.self) { _ in
                Rectangle().fill(Color(red:0.93,green:0.29,blue:0.14)).frame(width:5,height:25)
            }
        }.transformEffect(CGAffineTransform(a:1,b:0,c:-0.38,d:1,tx:5,ty:0)).padding(.horizontal,5)
    }
}

private enum PageArt {
    static let backdrop: UIImage = {
        if let path = Bundle.main.path(forResource:"sunset",ofType:"png"),
           let image = UIImage(contentsOfFile:path) { return image }
        return UIImage()
    }()
    static let ink = Color(red:0.08,green:0.13,blue:0.19)
}

struct Spotlight: View {
    @EnvironmentObject private var store: Store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var size
    let item: Item
    var body: some View {
        let history = store.catalog.currentLine(item)
        ViewThatFits(in:.horizontal) {
            HStack(spacing:7) {
                copy(history).frame(minWidth:151,maxWidth:.infinity,alignment:.leading)
                image.frame(width:116).padding(.trailing,7)
            }
            VStack { image.frame(width:135); copy(history) }
        }
        .padding(.horizontal,18).padding(.vertical,21).padding(.bottom,13)
        .frame(maxWidth:.infinity,minHeight:235,alignment:.leading)
        .background {
            GeometryReader { size in
                Image(uiImage:PageArt.backdrop).resizable()
                    .frame(width:size.size.width*1.22,height:size.size.height)
                    .offset(x:-size.size.width*0.09)
                    .overlay(LinearGradient(colors:[Color(red:1,green:0.92,blue:0.78).opacity(0.56),.clear],startPoint:.leading,endPoint:.center))
            }
            .background(Color(red:1,green:0.9,blue:0.75))
        }
        .environment(\.colorScheme,.light)
        .clipShape(RoundedRectangle(cornerRadius:11,style:.continuous))
    }

    var image: some View {
        NavigationLink { DetailScreen(item:item) } label: {
            Art(item:item).shadow(color:.black.opacity(0.54),radius:12,y:11)
                .rotationEffect(.degrees(reduced ? 0 : 9))
        }.buttonStyle(.plain)
    }
    func copy(_ points: [Sample]) -> some View {
        VStack(alignment:.leading,spacing:5) {
            HStack(spacing:1) {
                Stripes().scaleEffect(0.54).frame(width:21,height:13)
                Text("FEATURED CARD").font(.system(.caption2,design:.monospaced,weight:.semibold)).tracking(0.8)
            }
            Text(item.short).font(.system(.title,design:.serif,weight:.black)).tracking(-1.3)
                .lineLimit(1).minimumScaleFactor(0.60).padding(.top,9)
            Text(item.caption).font(.caption.weight(.medium)).lineLimit(2)
            HStack(spacing:6) {
                Text(usd(item.price)).font(.title3.bold())
                Delta(fraction:points.lastDays(7).change)
            }.minimumScaleFactor(0.8).padding(.vertical,7)
            HStack {
                NavigationLink { DetailScreen(item:item) } label: {
                    Text("View card")
                        .font(.subheadline.bold()).padding(.horizontal,14).frame(minHeight:42)
                        .background(PageArt.ink,in:RoundedRectangle(cornerRadius:6)).foregroundStyle(.white)
                }
                StarButton(item:item)
            }
        }.foregroundStyle(PageArt.ink)
    }
}

struct DiscoverScreen: View {
    @ObservedObject private var alerts = StockAlerts.shared
    @EnvironmentObject private var store: Store
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var channel = Channel.en
    @State private var range = 30
    @State private var settings = false
    @State private var expanded = false
    @State private var slide = 0
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    @ScaledMetric private var cardWidth: CGFloat = 142
    var body: some View {
        ScrollView {
            LazyVStack(alignment:.leading,spacing:17) {
                HStack(spacing:8) {
                    Stripes()
                    Text("Comps").font(.system(size:32,weight:.black)).italic().tracking(-2)
                    Spacer()
                    Button { alerts.open = true } label: {
                        Label("Stock",systemImage:"storefront").font(.subheadline.bold())
                            .padding(.horizontal,10).frame(height:38).background(Color.ember.opacity(0.16),in:Capsule())
                    }.accessibilityLabel("Dollar General stock")
                    Button { store.route = 3 } label: {
                        Image(systemName:store.reached.isEmpty ? "bell" : "bell.badge.fill")
                            .frame(width:40,height:44)
                    }.accessibilityLabel("Price alerts")
                    Button { settings = true } label: { Image(systemName:"gearshape").frame(width:34,height:44) }.accessibilityLabel("Settings")
                }.foregroundStyle(.primary).padding(.horizontal,17)
                if Date().timeIntervalSince(store.catalog.timestamp) > 129600 {
                    Text("Saved prices · \(store.catalog.timestamp.formatted(date:.abbreviated,time:.omitted))").font(.caption).padding(.horizontal)
                }
                NavigationLink { BuyingGuide() } label: {
                    HStack {
                        Image(systemName:"chart.bar.xaxis").foregroundStyle(Color.ember)
                        VStack(alignment:.leading) {
                            Text("Collector lab").font(.headline)
                            Text("Pack value, grading & finishing sets").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Image(systemName:"chevron.right").font(.caption.bold())
                    }.padding(14).background(Color.surface,in:RoundedRectangle(cornerRadius:15))
                }.buttonStyle(.plain).padding(.horizontal,17)
                if typeSize.isAccessibilitySize {
                    if let first = store.catalog.featured.first, let item = store.catalog.items[first] {
                        Spotlight(item:item).padding(.horizontal)
                    }
                } else {
                    TabView(selection:$slide) {
                        ForEach(Array(store.catalog.featured.enumerated()),id:\.offset) { index,id in
                            if let item = store.catalog.items[id] { Spotlight(item:item).padding(.horizontal).tag(index) }
                        }
                    }
                    .tabViewStyle(.page(indexDisplayMode:.never)).frame(height:typeSize > .large ? 310 : 240)
                    .overlay(alignment:.bottomLeading) {
                        HStack(spacing:3) {
                            ForEach(store.catalog.featured.indices,id:\.self) { n in
                                Rectangle().fill(PageArt.ink.opacity(slide == n ? 1 : 0.24)).frame(width:17,height:3)
                            }
                        }.padding(.leading,36).padding(.bottom,19).accessibilityHidden(true)
                    }
                }
                VStack(alignment:.leading,spacing:15) {
                    HStack {
                        Text("Chase cards").font(.system(.title2,design:.serif,weight:.bold)).tracking(-0.8)
                        Spacer()
                        Menu {
                            Picker("Product",selection:$channel) {
                                ForEach(Channel.allCases) { Text($0.title).tag($0) }
                            }
                        } label: {
                            HStack { Text(channel.title); Image(systemName:"chevron.down") }
                                .font(.subheadline.bold()).foregroundStyle(.primary)
                        }
                    }.padding(.horizontal)
                    Divider().padding(.horizontal)
                    ScrollView(.horizontal) {
                        LazyHStack(spacing:15) {
                            ForEach(store.catalog.picks[channel] ?? [],id:\.self) { id in
                                if let item = store.catalog.items[id] { ChaseTile(item:item).frame(width:min(cardWidth,220)) }
                            }
                        }.scrollTargetLayout()
                    }
                    .contentMargins(.horizontal,16,for:.scrollContent).scrollTargetBehavior(.viewAligned)
                    .scrollIndicators(.hidden).id(channel)
                }
                VStack(spacing:12) {
                    HStack {
                        SectionTitle("Market movers","waveform.path.ecg")
                        Spacer()
                        Picker("Period",selection:$range) { Text("7D").tag(7); Text("30D").tag(30) }
                            .pickerStyle(.segmented).frame(width:98)
                    }
                    ForEach(Array(store.catalog.movers.prefix(expanded ? 12 : 4)),id:\.self) { id in
                        if let item = store.catalog.items[id] {
                            let values = store.catalog.currentLine(item)
                            ProductLink(item:item,note:item.set,spark:values.lastDays(range)).buttonStyle(.plain)
                            Divider()
                        }
                    }
                    Button(expanded ? "Show fewer" : "View all movers") { expanded.toggle() }.font(.subheadline.bold())
                }.padding(.horizontal)
                VStack(alignment:.leading,spacing:14) {
                    Button { alerts.open = true } label: { SectionTitle("Dollar General · 76134","storefront") }

                    NavigationLink { SetsScreen() } label: { SectionTitle("Set library","square.grid.2x2") }
                    NavigationLink { TradeScreen() } label: { SectionTitle("Trade desk","arrow.left.arrow.right") }
                    Divider()
                    SectionTitle("Below market","tag")
                    ForEach(Array(store.catalog.deals.prefix(10))) { deal in
                        if let item = store.catalog.items[deal.item] {
                            ProductLink(item:item,note:"\(Int(deal.discount * 100))% below · \(item.set)",value:usd(deal.ask),variant:deal.variant)
                        }
                    }
                    Text("Low asks from the price feed. Check printing, condition and availability.").font(.caption).foregroundStyle(.secondary)
                }.buttonStyle(.plain).padding(.horizontal)
            }.padding(.vertical,10)
        }
        .background(scheme == .light ? Color(red:0.978,green:0.974,blue:0.952) : Color(red:0.06,green:0.07,blue:0.085))
        .toolbar(.hidden, for:.navigationBar)
        .animation(reduced ? nil : .snappy(duration:0.25),value:channel)
        .sheet(isPresented:$alerts.open) { StockSheet() }
        .sheet(isPresented:$settings) { SettingsScreen() }
        .refreshable { await store.refresh() }
    }
}

struct SetsScreen: View {
    var planning=false
    @EnvironmentObject private var store: Store
    @State private var search = ""
    var body: some View {
        let owned = Set(store.book.lots.map { $0.product })
        let pins = Set(store.book.pins ?? [])
        let covers = ranked(owned,pins)
        List {
            ForEach(covers,id:\.self) { id in
                if let card = store.catalog.items[id], search.isEmpty || (card.set + card.code).localizedCaseInsensitiveContains(search) {
                    let ids = (store.catalog.sets[card.setID] ?? []).filter { store.catalog.items[$0]?.type != .sealed }
                    let count = ids.filter { owned.contains($0) }.count
                    NavigationLink { if planning {SetPlan(setID:card.setID)} else {SetDetail(cover:card)} } label: {
                        HStack(spacing:16) {
                            Art(item:card).frame(width:47).rotationEffect(.degrees(-6))
                            VStack(alignment:.leading,spacing:6) {
                                HStack {
                                    Text(card.set).font(.headline)
                                    if pins.contains(card.setID) { Image(systemName:"pin.fill").foregroundStyle(Color.ember) }
                                }
                                ProgressView(value:Double(count),total:Double(max(1,ids.count)))
                                Text("\(card.type == .ja ? "JP" : "EN") · \(count) of \(ids.count)").font(.caption).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical,6)
                    }.swipeActions(edge:.leading) {
                        Button(pins.contains(card.setID) ? "Unpin" : "Pin",systemImage:"pin") {
                            _ = store.change { $0.togglePin(card.setID) }
                        }.tint(Color.ember)
                    }
                }
            }
        }.searchable(text:$search,prompt:"Set or abbreviation").navigationTitle(planning ? "Finish a set" : "Set library")
    }

    private func ranked(_ owned:Set<Int>,_ pins:Set<String>) -> [Int] {
        var scores:[Int:Double] = [:]
        for id in store.catalog.covers {
            guard let card = store.catalog.items[id] else { continue }
            let ids = (store.catalog.sets[card.setID] ?? []).filter { store.catalog.items[$0]?.type != .sealed }
            let fraction = Double(ids.filter { owned.contains($0) }.count) / Double(max(1,ids.count))
            scores[id] = fraction + (pins.contains(card.setID) ? 2 : 0)
        }
        return store.catalog.covers.sorted { scores[$0,default:0] > scores[$1,default:0] }
    }
}

struct SetDetail: View {
    let cover: Item
    @State private var selection = 0
    @EnvironmentObject private var store: Store
    var body: some View {
        let all = (store.catalog.sets[cover.setID] ?? []).compactMap { store.catalog.items[$0] }
        let cards = all.filter { $0.type != .sealed }
        let owned = Set(store.book.lots.map { $0.product })
        let missing = cards.filter { !owned.contains($0.id) }
        let groups = [cards,missing,cards.filter { owned.contains($0.id) },all.filter { $0.type == .sealed }]
        ScrollView {
            VStack(alignment:.leading,spacing:18) {
                Text("\(cards.count - missing.count) of \(cards.count) owned").font(.title3.bold())
                Text("\(usd(missing.compactMap { $0.price }.reduce(0,+))) for priced missing cards, one of each.").font(.subheadline).foregroundStyle(.secondary)
                NavigationLink { SetPlan(setID:cover.setID) } label:{Label("Plan my remaining cards",systemImage:"list.bullet.clipboard")}
                Picker("Show",selection:$selection) {
                    Text("Cards").tag(0); Text("Missing").tag(1); Text("Owned").tag(2); Text("Sealed").tag(3)
                }.pickerStyle(.segmented)
                if groups[selection].isEmpty { ContentUnavailableView("No products here",systemImage:"square.grid.2x2") }
                LazyVGrid(columns:[GridItem(.adaptive(minimum:132),spacing:14)],spacing:20) {
                    ForEach(groups[selection]) { item in
                        ChaseTile(item:item).saturation(item.type == .sealed || owned.contains(item.id) ? 1 : 0).opacity(item.type == .sealed || owned.contains(item.id) ? 1 : 0.58).overlay(alignment:.topTrailing) {
                            if owned.contains(item.id) { Image(systemName:"checkmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(.white,Color.gain).padding(6) }
                        }
                    }
                }
            }.padding()
        }.navigationTitle(cover.set).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            let pinned = store.book.pins?.contains(cover.setID) == true
            Button(pinned ? "Unpin set" : "Pin set",systemImage:pinned ? "pin.slash" : "pin") {
                _ = store.change { $0.togglePin(cover.setID) }
            }
        }
    }
}


private let stockHost = "https://fnjndkycbkfbzosqqswa.supabase.co/functions/v1/inventory"
private let stockHour = 3600000.0
private struct Inventory: Decodable {
    let at:Double
    let stores:[Shop]
    let pushReady:Bool?
    let events:[Event]?
    struct Event:Decodable { let at:Double; let store:Int }
    struct Shop:Decodable,Identifiable {
        let id:Int
        let address:String
        let lat,lon:Double
        let items:[Product]
    }
    struct Product:Decodable,Identifiable {
        let upc,name:String
        let history:[[Double]]?
        let state:Reading?
        var id:String {upc}
        var label:String {
            guard let s=state,Date().timeIntervalSince1970*1000-s.at<3*stockHour else{return "Stale"}
            if s.count==0 {return "Out"}
            if let rise=s.rise,Date().timeIntervalSince1970*1000-rise.at<6*stockHour {return "Likely restock"}
            if s.count<=s.floor {return "Usual count"}
            return s.pending==nil ? "Reported" : "Checking rise"
        }
    }
    struct Signal:Decodable {let at:Double;let from:Int?}
    struct Reading:Decodable {
        let at:Double
        let count,floor:Int
        let rise,pending:Signal?
    }
}

final class StockDelegate:NSObject,UIApplicationDelegate,UNUserNotificationCenterDelegate {
    func application(_ application:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool {
        UNUserNotificationCenter.current().delegate=self
        BGTaskScheduler.shared.register(forTaskWithIdentifier:StockAlerts.taskID,using:.main) { job in
            let work=Task { @MainActor in
                let alerts=StockAlerts.shared
                alerts.schedule()
                let ok=await alerts.check(background:true)
                job.setTaskCompleted(success:ok && !Task.isCancelled)
            }
            job.expirationHandler={work.cancel()}
        }
        return true
    }
    func application(_ application:UIApplication,didRegisterForRemoteNotificationsWithDeviceToken token:Data) {
        Task { @MainActor in await StockAlerts.shared.register(token.map{String(format:"%02x",$0)}.joined()) }
    }
    func application(_ application:UIApplication,didFailToRegisterForRemoteNotificationsWithError error:Error) {
        Task { @MainActor in StockAlerts.shared.message="Push registration failed. Check your connection and app signing." }
    }
    func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification) async -> UNNotificationPresentationOptions { [.banner,.sound] }
    func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse) async {
        let id=response.notification.request.content.userInfo["store"] as? Int
        let account=response.notification.request.content.userInfo["account"] as? String
        await MainActor.run { StockAlerts.shared.show(id,account:account) }
    }
}

@MainActor final class StockAlerts:ObservableObject {
    static let shared=StockAlerts()
    @Published var open=false
    @Published var message=""
    @Published var active:[Int]=[]
    private var wanted:[Int]=[]
    private weak var store:Store?
    private var owner=""
    private let defaults=UserDefaults.standard
    static let taskID="com.comps.studio.restock"
    @Published var destination:Int?
    @Published var local=false
    @Published var checked:Date?
    private var checking=false
    private var schedulingIssue=false
    private var localID:String {defaults.string(forKey:"dg.local") ?? ""}
    private var ids:[Int] {defaults.array(forKey:"dg.stores") as? [Int] ?? []}
    func show(_ id:Int?=nil,account:String?=nil){
        if let account, account != localID {return}
        store?.route=0
        destination=id
        open=true
    }
    func schedule(){
        guard !localID.isEmpty else{return}
        // Leave earliestBeginDate unset. Submit only on opt-in and when the previous task runs.
        do {try BGTaskScheduler.shared.submit(BGAppRefreshTaskRequest(identifier:Self.taskID));schedulingIssue=false}
        catch {schedulingIssue=true;message="Background checks unavailable. Check Background App Refresh in Settings."}
    }
    private func stopLocal(){
        let prior=localID
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier:Self.taskID)
        for id in ids {defaults.removeObject(forKey:"dg.since.\(id)")}
        for key in ["dg.local","dg.stores","dg.checked"] {defaults.removeObject(forKey:key)}
        local=false;checked=nil;message=""
        if !prior.isEmpty {UNUserNotificationCenter.current().removeAllDeliveredNotifications()}
    }
    func updateStores(_ shops:[Int],account:String){
        guard account==localID else{return}
        let before=Set(ids),after=Set(shops)
        for id in before.subtracting(after){defaults.removeObject(forKey:"dg.since.\(id)")}
        for id in after.subtracting(before){defaults.set(Date().timeIntervalSince1970*1000,forKey:"dg.since.\(id)")}
        defaults.set(shops,forKey:"dg.stores")
        local=true
    }
    func toggleLocal(_ shops:[Int],app:Store) async {
        if local {stopLocal();return}
        guard let account=app.member?.user.id,!shops.isEmpty else{return}
        do {
            let accepted=try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound])
            guard app.member?.user.id==account else{return}
            guard accepted else{message="Allow notifications for Comps in Settings.";return}
            stopLocal()
            defaults.set(account,forKey:"dg.local")
            updateStores(shops,account:account)
            schedule()
            _=await check()
        }catch{message="Couldn't enable notifications. Try again."}
    }
    private static func candidate(_ shop:Inventory.Shop,since:Double,now:Double)->(Double,String)? {
        let fresh=shop.items.compactMap { item -> (Double,String)? in
            guard let s=item.state,let rise=s.rise,let from=rise.from,
                  rise.at>since,rise.at<=now,s.at>=rise.at,now-rise.at<=3*stockHour,
                  s.count>max(from,s.floor) else{return nil}
            return (rise.at,item.name)
        }
        guard let at=fresh.map({$0.0}).max() else{return nil}
        return (at,fresh.filter{$0.0==at}.map{$0.1}.joined(separator:", "))
    }
    #if DEBUG
    static func verifyAlerts() throws {
        func matches(_ count:Int,_ age:Double,_ since:Double)->Bool {
            let at=20*stockHour-age
            let reading=Inventory.Reading(at:at,count:count,floor:2,rise:.init(at:at,from:3),pending:nil)
            let shop=Inventory.Shop(id:1,address:"Test",lat:0,lon:0,items:[.init(upc:"1",name:"Pack",history:nil,state:reading)])
            return candidate(shop,since:since,now:20*stockHour) != nil
        }
        guard matches(4,0,1), !matches(3,0,1), !matches(5,4*stockHour,1),
              !matches(4,0,20*stockHour),!matches(4,-1,1) else{throw URLError(.cannotParseResponse)}
    }
    #endif
    @discardableResult func check(background:Bool=false) async -> Bool {
        let account=localID
        guard !account.isEmpty,!checking else{return true}
        checking=true
        defer{checking=false}
        let center=UNUserNotificationCenter.current()
        let status=await center.notificationSettings().authorizationStatus
        guard status == .authorized || status == .provisional else{
            message="Allow notifications for Comps in Settings.";return false
        }
        var results:[Inventory.Shop]=[]
        // Locked devices use public readings for the last synced IDs. Never weaken Keychain protection.
        if !background,let session=store?.member,session.user.id==account {
            do {
                var req=URLRequest(url:URL(string:stockHost+"/stock/favorites")!,timeoutInterval:12)
                req.httpMethod="POST"
                req.setValue("Bearer "+session.access_token,forHTTPHeaderField:"Authorization")
                req.setValue("application/json",forHTTPHeaderField:"Content-Type")
                req.httpBody=Data("{}".utf8)
                let (data,response)=try await MemberAPI.client.data(for:req)
                guard (response as? HTTPURLResponse)?.statusCode==200 else{throw URLError(.badServerResponse)}
                struct Favorites:Decodable{let stores:[Inventory.Shop]}
                results=try JSONDecoder().decode(Favorites.self,from:data).stores
                updateStores(results.map{$0.id},account:account)
            }catch{message="Couldn’t refresh favorites. Retrying automatically.";return false}
        } else {
            let saved=ids
            results=await withTaskGroup(of:Inventory.Shop?.self) { group in
                var shops:[Inventory.Shop]=[]
                var remaining=saved.makeIterator()
                func fetch(_ id:Int) async -> Inventory.Shop? {
                    guard let url=URL(string:stockHost+"/stock/store?id="+String(id)) else{return nil}
                    do{
                        let (data,_)=try await URLSession.shared.data(for:URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:9))
                        return try JSONDecoder().decode(DGResult.self,from:data).shop
                    }catch{return nil}
                }
                for _ in 0..<4 {if let id=remaining.next(){group.addTask{await fetch(id)}}}
                for await shop in group {
                    if let shop {shops.append(shop)}
                    if !Task.isCancelled,let id=remaining.next(){group.addTask{await fetch(id)}}
                }
                return shops
            }
        }
        var ok=results.count==ids.count
        for shop in results {
            guard !Task.isCancelled,account==localID else{return false}
            let key="dg.since.\(shop.id)"
            let since=defaults.double(forKey:key)
            guard ids.contains(shop.id),since>0,let (at,names)=Self.candidate(shop,since:since,now:Date().timeIntervalSince1970*1000) else{continue}
            let content=UNMutableNotificationContent()
            content.title="Dollar General · Likely restock"
            content.body=shop.address+" · "+names
            content.sound = .default
            content.threadIdentifier="dg.\(shop.id)"
            content.userInfo=["store":shop.id,"account":account]
            let identifier="dg.\(shop.id).\(Int(at))"
            do {
                try await center.add(UNNotificationRequest(identifier:identifier,content:content,trigger:nil))
                if account==localID,ids.contains(shop.id){defaults.set(at,forKey:key)}
                else {center.removeDeliveredNotifications(withIdentifiers:[identifier])}
            }catch{ok=false}
        }
        guard !Task.isCancelled,account==localID else{return false}
        if ok {
            checked=Date();defaults.set(checked,forKey:"dg.checked")
            if !schedulingIssue {message=""}
        } else {message="Some stores couldn’t be checked. Retrying automatically."}
        return ok
    }
    func restore(_ app:Store) {
        store=app
        if open {app.route=0}
        guard let session=app.member else{return}
        if !localID.isEmpty && localID != session.user.id {stopLocal()}
        local=localID==session.user.id
        checked=defaults.object(forKey:"dg.checked") as? Date
        if local {
            BGTaskScheduler.shared.getPendingTaskRequests { requests in
                if requests.isEmpty {Task { @MainActor in StockAlerts.shared.schedule() }}
            }
        }
        owner=session.user.id
        active=defaults.array(forKey:"stock."+owner) as? [Int] ?? []
        wanted=active
        if !active.isEmpty {UIApplication.shared.registerForRemoteNotifications()}
    }
    func enable(_ ids:[Int],app:Store) async {
        guard let session=app.member,!ids.isEmpty else{return}
        store=app
        owner=session.user.id
        do {
            guard try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound]) else{
                message="Allow notifications in iPhone Settings to receive alerts.";return
            }
            wanted=ids
            message="Connecting to Apple…"
            UIApplication.shared.registerForRemoteNotifications()
        } catch {message="Couldn’t request notifications. Try again."}
    }
    private func save(_ session:MemberSession,_ token:String,_ ids:[Int]) async throws {
        var request=URLRequest(url:URL(string:stockHost+"/stock/subscription")!,timeoutInterval:15)
        request.httpMethod="POST"
        request.setValue("Bearer "+session.access_token,forHTTPHeaderField:"Authorization")
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        #if DEBUG
        let sandbox=true
        #else
        let sandbox=false
        #endif
        request.httpBody=try JSONSerialization.data(withJSONObject:["token":token,"stores":ids,"sandbox":sandbox])
        let (_,response)=try await MemberAPI.client.data(for:request)
        guard (response as? HTTPURLResponse)?.statusCode==200 else{throw URLError(.badServerResponse)}
        defaults.set(ids,forKey:"stock."+session.user.id)
        if owner==session.user.id {active=ids; message=ids.isEmpty ? "Alerts off." : "Watching \(ids.count) stores."}
    }
    func register(_ token:String) async {
        guard let session=store?.member,session.user.id==owner,!wanted.isEmpty else{return}
        do {try await save(session,token,wanted)} catch {message="Couldn’t save alerts. Check sign-in and try again."}
    }
    func disable(_ session:MemberSession) async {
        wanted=[]
        do {try await save(session,"",[]);UIApplication.shared.unregisterForRemoteNotifications()}
        catch {message="Couldn’t turn off alerts. Please retry."}
    }
    func signOut(_ session:MemberSession) async {
        if session.user.id==localID {stopLocal()}
        guard !active.isEmpty else{return}
        UIApplication.shared.unregisterForRemoteNotifications()
        active=[];wanted=[];message=""
        defaults.removeObject(forKey:"stock."+session.user.id)
        try? await save(session,"",[])
    }
}

private final class StoreLocation:NSObject,ObservableObject,CLLocationManagerDelegate {
    private let manager=CLLocationManager()
    @Published var point:CLLocation?
    @Published var issue=""
    private var requested=false
    func locate(){
        if point != nil { point=nil;issue="";return }
        requested=true;issue="Locating…"
        manager.delegate=self
        manager.desiredAccuracy=kCLLocationAccuracyHundredMeters
        if manager.authorizationStatus == .notDetermined {manager.requestWhenInUseAuthorization()}
        else {locationManagerDidChangeAuthorization(manager)}
    }
    func locationManagerDidChangeAuthorization(_ manager:CLLocationManager){
        guard requested else{return}
        switch manager.authorizationStatus {
        case .authorizedAlways,.authorizedWhenInUse: manager.requestLocation()
        case .restricted,.denied: issue="Location is off. Showing your selected ZIP.";requested=false
        default:break
        }
    }
    func locationManager(_ manager:CLLocationManager,didUpdateLocations locations:[CLLocation]){
        point=locations.last;issue="";requested=false
    }
    func locationManager(_ manager:CLLocationManager,didFailWithError error:Error){
        issue="Location unavailable. Showing your selected ZIP.";requested=false
    }
}

private struct StockSheet:View {
    @EnvironmentObject private var app:Store
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var alerts=StockAlerts.shared
    @StateObject private var location=StoreLocation()
    @State private var snapshot:Inventory?
    @State private var errorText=""
    @State private var radius=10
    @State private var input="76134"
    @State private var zip="76134"
    @State private var center:CLLocation?
    @State private var areaLabel="Fort Worth"
    @State private var searching=false
    @State private var queryID=UUID()
    @State private var limit=6
    @State private var more=false
    @State private var partial=false
    @State private var focusDay:Date?
    @State private var days=7
    @State private var storeID=0
    @State private var onlyRises=false
    @State private var favorites:[Inventory.Shop]=[]
    @State private var updating=false
    @State private var favoriteError=""
    @State private var alertShop:Inventory.Shop?
    @State private var showFavorites=false
    private struct SavedStores:Decodable {let stores:[Inventory.Shop];let pushReady:Bool}
    private func syncFavorites(_ shop:Inventory.Shop?=nil) async {
        guard let session=app.member else {favorites=[];return}
        guard !updating else{return}
        updating=true
        defer{updating=false}
        var body:[String:Any]=[:]
        if let shop {body=["store":shop.id,"favorite":!favorites.contains(where:{$0.id==shop.id})]}
        do {
            var req=URLRequest(url:URL(string:stockHost+"/stock/favorites")!,timeoutInterval:18)
            req.httpMethod="POST"
            req.setValue("Bearer "+session.access_token,forHTTPHeaderField:"Authorization")
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpBody=try JSONSerialization.data(withJSONObject:body)
            let (data,response)=try await MemberAPI.client.data(for:req)
            guard (response as? HTTPURLResponse)?.statusCode==200 else {throw URLError(.badServerResponse)}
            let saved=try JSONDecoder().decode(SavedStores.self,from:data)
            guard app.member?.user.id==session.user.id else{return}
            favorites=saved.stores
            alerts.updateStores(saved.stores.map{$0.id},account:session.user.id)
            favoriteError=""
        } catch {favoriteError="Couldn’t sync favorites. Check sign-in and pull down to retry."}
    }
    private var favoriteSection:some View {
        Section {
            if app.member==nil {
                NavigationLink {AccountScreen()} label:{Label("Sign in to save stores",systemImage:"star")}
            } else {
                Toggle("Favorites only (\(favorites.count))",isOn:$showFavorites)
                if !favoriteError.isEmpty {Text(favoriteError).font(.caption)}
                if showFavorites && favorites.isEmpty {Text("Tap the star at a store to keep tracking it.")}
            }
        } footer:{Text("Favorites stay tracked across ZIP searches until you remove them.")}
    }
    private func miles(_ shop:Inventory.Shop)->Double {
        let origin=location.point ?? center ?? CLLocation(latitude:32.6469,longitude:-97.3325)
        return origin.distance(from:CLLocation(latitude:shop.lat,longitude:shop.lon))/1609.344
    }
    private func search(_ value:String,near point:CLLocation?=nil) async {
        guard value.range(of:"^[0-9]{5}$",options:.regularExpression) != nil else {errorText="Enter a five-digit ZIP code.";return}
        let token=UUID()
        queryID=token
        searching=true
        errorText=""
        defer {if token==queryID {searching=false}}
        do {
            let area:DGArea
            if let point {
                let lat=point.coordinate.latitude,lon=point.coordinate.longitude
                area=try await Task.detached {try DGArea.around(lat,lon)}.value
            } else {
                let url=URL(string:stockHost+"/stock/area?zip="+value+"&miles=25")!
                let (data,response)=try await URLSession.shared.data(for:URLRequest(url:url,timeoutInterval:35))
                guard (response as? HTTPURLResponse)?.statusCode==200 else{throw URLError(.badURL)}
                area=try JSONDecoder().decode(DGArea.self,from:data)
            }
            if token != queryID{return}
            let all=area.stores.filter{$0.distance<=Double(radius)}
            let count=value==zip ? limit : 6
            var shops:[Inventory.Shop]=[]
            var events:[Inventory.Event]=[]
            for entry in all.prefix(count) {
                if token != queryID || Task.isCancelled{return}
                if let result=try? await DGResult.load(entry.id,zip:point == nil ? value : (entry.zip ?? value)){
                    shops.append(result.shop);events+=result.events
                }
            }
            if token != queryID{return}
            if shops.isEmpty && !all.isEmpty {throw URLError(.cannotLoadFromNetwork)}
            let stamp=shops.flatMap{$0.items}.compactMap{$0.state?.at}.max() ?? Date().timeIntervalSince1970*1000
            snapshot=Inventory(at:stamp,stores:shops,pushReady:nil,events:events)
            center=CLLocation(latitude:area.lat,longitude:area.lon)
            if point == nil {location.point=nil}
            zip=value;input=value;areaLabel=point == nil ? area.city+", "+area.state : "Near you"
            partial=area.partial || shops.count<min(count,all.count)
            limit=count;more=all.count>count
            storeID=0
        } catch { if token==queryID {errorText="Couldn’t load that ZIP. Check it and try again."} }
    }
    private func refresh() async {
        if searching{return}
        if center != nil || location.point != nil {await search(zip,near:location.point);return}
        let token=queryID
        do {
            let data=try await Catalog.download(stockHost+"/feed/stock.json")
            if token==queryID {snapshot=try JSONDecoder().decode(Inventory.self,from:data);errorText=""}
        } catch {errorText="Couldn’t update inventory. Pull down to retry."}
    }
    var body:some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("ZIP code",text:$input).keyboardType(.numberPad)
                        Button("Search"){location.point=nil;Task{await search(input)}}.disabled(searching)
                    }
                    if searching {ProgressView("Checking stores…")}
                    if partial {Text("Showing available stores. Some locations may be missing.").font(.caption)}
                }
                favoriteSection
                if !favorites.isEmpty || alerts.local || !alerts.active.isEmpty {notifications(favorites.map{$0.id})}
                if !errorText.isEmpty {Text(errorText)}
                if let data=snapshot {
                    let shops=data.stores.sorted{miles($0)<miles($1)}
                    Section {
                        HStack {
                            Label(location.point == nil ? zip : "Your area",systemImage:"storefront")
                            Spacer()
                            Button(location.point == nil ? "Near me" : "Reset"){
                                if location.point == nil {location.locate()}
                                else {location.point=nil;limit=6;Task{await search(zip)}}
                            }
                        }
                        if !location.issue.isEmpty {Text(location.issue)}
                        Picker("Distance",selection:$radius) {
                            ForEach([10,25],id:\.self) { r in Text("\(r) mi").tag(r) }
                        }.pickerStyle(.segmented)
                    } header:{Text("Dollar General · "+areaLabel)} footer:{
                        Text("Checked \(Date(timeIntervalSince1970:data.at/1000).formatted(date:.abbreviated,time:.shortened)) · 30–60 min cadence")
                    }
                    let nearby=shops.filter{miles($0)<=Double(radius)}
                    if more { Button("Load more stores"){limit+=6;Task{await search(zip,near:location.point)}}.disabled(searching) }
                    if showFavorites {
                        ForEach(favorites){shop in shopSection(shop)}
                    } else if nearby.isEmpty { Text("No tracked stores in range. Try a wider area or reset to 76134.") }
                    else {

                        history(data,nearby)
                        Toggle("Recent restocks only",isOn:$onlyRises)
                        let shown=nearby.filter{shop in !onlyRises || shop.items.contains{$0.label=="Likely restock"}}
                        if shown.isEmpty { Text("No likely restocks in the last six hours.") }
                        ForEach(shown){shop in shopSection(shop)}
                    }
                } else if errorText.isEmpty { ProgressView("Checking nearby stores") }
            }
            .navigationTitle("Local stock")
            .navigationDestination(item:$alerts.destination){ id in
                if let shop=favorites.first(where:{$0.id==id}) ?? alertShop,shop.id==id {
                    StockTrend(shop:shop,zip:zip)
                }else{
                    ProgressView("Opening store").task(id:id){
                        do{alertShop=try await DGResult.load(id,zip:zip).shop}
                        catch{alerts.destination=nil;favoriteError="Couldn’t open this store. Try again."}
                    }
                }
            }
            .toolbar {Button("Done"){dismiss()}}
            .refreshable {await refresh();await syncFavorites()}
            .task(id:app.member?.user.id){favorites=[];showFavorites=false;await syncFavorites()}
            .onChange(of:radius){storeID=0;limit=6;Task{await search(zip,near:location.point)}}
            .onChange(of:location.point){
                storeID=0
                if let point=location.point {limit=6;showFavorites=false;Task{await search(zip,near:point)}}
            }
            .task {
                while !Task.isCancelled {
                    await refresh()
                    do {try await Task.sleep(for:.seconds(300));await syncFavorites()} catch {break}
                }
            }
        }
    }
    private func notifications(_ ids:[Int])->some View {
        Section {
            if let session=app.member {
                if alerts.active.isEmpty {
                    Button {Task {await alerts.toggleLocal(ids,app:app)}} label:{
                        Label(alerts.local ? "Turn off restock alerts" : "Enable restock alerts",systemImage:alerts.local ? "bell.slash" : "bell.badge")
                    }
                    if alerts.local {
                        if let date=alerts.checked {HStack{Text("Last check");Spacer();Text(date,style:.relative);Text("ago")}.font(.caption)}
                        Button("Check now"){Task{await alerts.check()}}
                        if UIApplication.shared.backgroundRefreshStatus != .available {
                            Link("Background refresh is off · Settings",destination:URL(string:UIApplication.openSettingsURLString)!)
                        }
                    }
                }
                if !alerts.active.isEmpty {
                    Button("Turn off alerts (\(alerts.active.count) stores)"){Task{await alerts.disable(session)}}
                }
                if !alerts.message.isEmpty {Text(alerts.message).font(.caption)}
            } else {Label("Sign in for restock alerts",systemImage:"bell")}
        } footer:{Text("Alerts follow your favorites after two elevated readings. iOS schedules background checks, so alerts can be delayed. Reopen Comps after force-quitting.")}
    }
    private struct Day:Identifiable {let id:Date;let count:Int}
    private func history(_ data:Inventory,_ shops:[Inventory.Shop])->some View {
        var calendar=Calendar(identifier:.gregorian)
        calendar.timeZone=TimeZone(identifier:"America/Chicago")!
        let start=calendar.startOfDay(for:Date())
        let ids=Set(shops.map{$0.id})
        let dates=(data.events ?? []).filter{ids.contains($0.store) && (storeID==0 || storeID==$0.store)}.map{calendar.startOfDay(for:Date(timeIntervalSince1970:$0.at/1000))}
        let series=(0..<days).map{i -> Day in
            let date=calendar.date(byAdding:.day,value:i-days+1,to:start)!
            return Day(id:date,count:dates.filter{$0==date}.count)
        }
        return Section {
            Picker("Store",selection:$storeID) {
                Text("All nearby").tag(0)
                ForEach(shops){shop in Text(shop.address).tag(shop.id)}
            }
            Picker("Period",selection:$days){Text("7 days").tag(7); Text("30 days").tag(30)}.pickerStyle(.segmented)
            HStack(alignment:.firstTextBaseline){
                Text("\(series.reduce(0){$0+$1.count})").font(.largeTitle.bold()).monospacedDigit()
                Text("likely restocks").foregroundStyle(.secondary)
            }
            if let focusDay,let picked=series.first(where:{calendar.isDate($0.id,inSameDayAs:focusDay)}){
                Text(picked.id.formatted(date:.abbreviated,time:.omitted)+" · "+String(picked.count)+" likely restocks").font(.caption.bold())
            }
            Chart(series){day in
                BarMark(x:.value("Date",day.id,unit:.day),y:.value("Restocks",day.count))
                    .foregroundStyle(Color.ember.gradient).cornerRadius(4)
            }
            .chartXSelection(value:$focusDay)
            .onChange(of:days){focusDay=nil}
            .chartYScale(domain:0...max(2,series.map{$0.count}.max() ?? 0))
            .chartYAxis {AxisMarks(values:.stride(by:1)){AxisGridLine();AxisValueLabel()}}
            .chartXAxis {AxisMarks(values:.stride(by:.day,count:days==7 ? 1 : 6)){AxisValueLabel(format:.dateTime.day())}}
            .frame(height:132)
            if series.allSatisfy({$0.count==0}) {Text("No recorded increases yet.").font(.caption).foregroundStyle(.secondary)}
        } header:{Text("Restock history")} footer:{Text("One event per store per check · Central time")}
    }
    private func shopSection(_ shop:Inventory.Shop)->some View {
        let saved=favorites.contains{$0.id==shop.id}
        return Section {
            NavigationLink {StockTrend(shop:shop,zip:zip)} label:{
                VStack(alignment:.leading,spacing:5){
                    Text(shop.address).font(.headline)
                    Label("Inventory history · #\(shop.id)",systemImage:"chart.xyaxis.line").font(.caption).foregroundStyle(Color.ember)
                }
            }
            if app.member != nil {
                Button {Task{await syncFavorites(shop)}} label:{
                    Label(saved ? "Remove from favorites" : "Favorite store",systemImage:saved ? "star.fill" : "star")
                }.disabled(updating)
            }
            ForEach(shop.items.filter{showFavorites || !onlyRises || $0.label=="Likely restock"}) { item in
                NavigationLink {StockTrend(shop:shop,zip:zip,initial:item.upc)} label:{
                    HStack {
                        VStack(alignment:.leading,spacing:4){
                            Text(item.name).font(.subheadline.weight(.medium))
                            Text(item.label).font(.caption).foregroundStyle(item.label=="Likely restock" ? Color.gain : Color.secondary)
                        }
                        Spacer()
                        Text(item.label=="Stale" ? "—" : String(item.state?.count ?? 0)).font(.title3.bold()).monospacedDigit()
                    }
                }
            }
        } header:{
            if !showFavorites {Text("\(miles(shop),specifier:"%.1f") mi")}
        }
    }
}

struct DGArea:Decodable {
    let city,state:String
    let lat,lon:Double
    let partial:Bool
    let stores:[Entry]
    struct Entry:Decodable {let id:Int; let distance:Double;let zip:String?}
    static func around(_ lat:Double,_ lon:Double) throws -> Self {
        let rows=try JSONDecoder().decode([[Double]].self,from:Catalog.bundled("near"))
        let point=CLLocation(latitude:lat,longitude:lon)
        var stores:[Entry]=[]
        for row in rows where row.count==4 && abs(row[2]-lat)<0.4 {
            let miles=point.distance(from:CLLocation(latitude:row[2],longitude:row[3]))/1609.344
            if miles<=25 {stores.append(Entry(id:Int(row[0]),distance:miles,zip:String(format:"%05d",Int(row[1]))))}
        }
        return DGArea(city:"Near you",state:"",lat:lat,lon:lon,partial:false,stores:stores.sorted{$0.distance<$1.distance})
    }
}
private struct DGResult:Decodable {
    let shop:Inventory.Shop
    let events:[Inventory.Event]
    static func load(_ id:Int,zip:String) async throws -> DGResult {
        let url=stockHost+"/stock/store?zip="+zip+"&id="+String(id)
        let data=try await Catalog.download(url)
        return try JSONDecoder().decode(DGResult.self,from:data)
    }
}
private struct StockTrend:View {
    let shop:Inventory.Shop
    let zip:String
    var initial:String?=nil
    @State private var result:DGResult?
    @State private var selected=""
    @State private var cursor:Date?
    @State private var period=1
    @State private var failed=false
    struct Point:Identifiable {
        let id:Date
        let count:Int
        let group:Int
    }
    private func nearest(_ points:[Point])->Point? {
        guard let cursor else{return points.last}
        return points.min{abs($0.id.timeIntervalSince(cursor))<abs($1.id.timeIntervalSince(cursor))}
    }
    private func series(_ item:Inventory.Product)->[Point] {
        var group=0
        var previous=Date.distantPast
        var list:[Point]=[]
        for pair in item.history ?? [] where pair.count==2 {
            let date=Date(timeIntervalSince1970:pair[0]/1000)
            if date.timeIntervalSinceNow < -Double(period)*86400 {continue}
            if date.timeIntervalSince(previous)>14400 {group+=1}
            list.append(Point(id:date,count:Int(pair[1]),group:group))
            previous=date
        }
        return list
    }
    private func load() async {
        do {result=try await DGResult.load(shop.id,zip:zip);failed=false}
        catch {failed=true}
    }
    var body:some View {
        List {
            if failed {Text("Couldn’t refresh store history. Pull down to retry.")}
            if let result {
                Section("Inventory history") {
                    ScrollView(.horizontal,showsIndicators:false){
                        HStack{
                            ForEach(result.shop.items){ i in
                                Button(i.name){selected=i.upc;cursor=nil}
                                    .buttonStyle(.bordered).tint(i.upc==selected ? Color.ember : Color.secondary)
                            }
                        }
                    }
                    Picker("Range",selection:$period){
                        Text("24H").tag(1);Text("7D").tag(7);Text("14D").tag(14)
                    }.pickerStyle(.segmented)
                    if let item=result.shop.items.first(where:{$0.upc==selected}) {
                        let points=series(item)
                        if let last=nearest(points) {
                            Text(item.name).font(.headline)
                            Text("\(last.count) reported").font(.title.bold())
                            Text(last.id.formatted()).font(.caption).foregroundStyle(.secondary)
                            Chart(points) { p in
                                LineMark(x:.value("Checked",p.id),y:.value("Count",p.count),series:.value("Run",p.group))
                                    .interpolationMethod(.stepEnd).foregroundStyle(Color.ember)
                                PointMark(x:.value("Checked",p.id),y:.value("Count",p.count))
                                    .symbolSize(p.id==last.id ? CGFloat(68) : CGFloat(10)).foregroundStyle(Color.ember)
                            }
                            .chartXScale(domain:Date().addingTimeInterval(-Double(period)*86400)...Date())
                            .chartYScale(domain:0...max(2,points.map{$0.count}.max() ?? 0))
                            .chartXSelection(value:$cursor)
                            .sensoryFeedback(.selection,trigger:last.id)
                            .frame(height:190)
                            DisclosureGroup("View readings"){ForEach(points.reversed()){p in HStack{Text(p.id.formatted());Spacer();Text(String(p.count)).monospacedDigit()}.font(.caption)}}
                            Text("\(points.count) checks since \(points[0].id.formatted()). Gaps over four hours are left blank.").font(.caption)
                        } else {Text("No readings in this period.")}
                    }
                }
                Section("Likely restocks · Last 30 days"){
                    let recent=result.events.filter{Date().timeIntervalSince1970-$0.at/1000<30*86400}
                    if recent.isEmpty {Text("No sustained increases recorded yet.")}
                    ForEach(recent.reversed(),id:\.at){event in
                        Text(Date(timeIntervalSince1970:event.at/1000).formatted())
                    }
                }
            } else if !failed {ProgressView("Loading store history")}
        }
        .navigationTitle(shop.address).navigationBarTitleDisplayMode(.inline)
        .task {selected=initial ?? shop.items.first?.upc ?? "";await load()}
        .refreshable {await load()}
    }
}
