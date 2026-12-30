import SwiftUI

struct LotEditor: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    let original: Lot
    @State private var lot: Lot
    @State private var selling = false
    @State private var paid: String
    @State private var estimate: String
    @State private var gross = ""
    @State private var fees = "0"
    @State private var units = 1
    @State private var deleting = false

    init(original: Lot) {
        self.original = original
        _lot = State(initialValue:original)
        _paid = State(initialValue:dollars(original.paid))
        _estimate = State(initialValue:dollars(original.value))
    }

    var canSave: Bool {
        if selling { return amount(gross) != nil && amount(fees) != nil }
        guard paid.isEmpty || amount(paid) != nil else { return false }
        return lot.condition != "Graded" || (!lot.grade.isEmpty && (estimate.isEmpty || amount(estimate) != nil))
    }
    var existing: Bool { store.book.lots.contains { $0.id == original.id } }

    var body: some View {
        NavigationStack {
            Form {
                if let item = store.catalog.items[lot.product] {
                    ItemRow(item:item,note:item.caption,value:usd(item.quote(original)))
                    if existing {
                        Picker("Action",selection:$selling) { Text("Edit").tag(false); Text("Record sale").tag(true) }
                            .pickerStyle(.segmented)
                    }
                    if selling { saleFields } else { fields(item) }
                    if existing && !selling {
                        Button("Remove entry",role:.destructive) { deleting = true }
                    }
                }
            }
            .navigationTitle(selling ? "Record sale" : existing ? "Manage copy" : "Add to collection")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement:.cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement:.confirmationAction) {
                    Button(selling ? "Sell" : "Save") { save() }.disabled(!canSave)
                }
            }
            .confirmationDialog("Remove all copies in this entry?",isPresented:$deleting) {
                Button("Remove entry",role:.destructive) {
                    if store.change({ $0.lots.removeAll { $0.id == original.id } }) { dismiss() }
                }
            }
        }
    }
    @ViewBuilder func fields(_ item: Item) -> some View {
        Section("Copies") {
            if item.type != .sealed {
                Picker("Printing",selection:$lot.variant) {
                    ForEach(item.variants) { Text($0.label).tag($0.id) }
                }
                Picker("Condition",selection:$lot.condition) {
                    ForEach(["NM","LP","MP","HP","DMG","Graded"],id:\.self) { Text($0).tag($0) }
                }
                if lot.condition == "Graded" {
                    TextField("Grade, e.g. PSA 10",text:$lot.grade)
                    TextField("Your estimate per copy ($)",text:$estimate).keyboardType(.decimalPad)
                } else { LabeledContent("Market per copy",value:usd(item.quote(lot))) }
            }
            Stepper("Quantity · \(lot.count)",value:$lot.count,in:1...9999)
            TextField("Paid per copy ($), optional",text:$paid).keyboardType(.decimalPad)
        }
        Section("Binder") {
            TextField("Binder name",text:$lot.binder)
            let names = Set(store.book.lots.map { $0.binder }).sorted()
            if !names.isEmpty {
                Menu("Choose existing binder") {
                    ForEach(names,id:\.self) { name in Button(name) { lot.binder = name } }
                }
            }
        }
    }

    var saleFields: some View {
        Section("Sale") {
            Stepper("Quantity · \(units)",value:$units,in:1...original.count)
            TextField("Total sale price ($)",text:$gross).keyboardType(.decimalPad)
            LabeledContent("Fees & shipping") {
                TextField("0",text:$fees).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
            }
            Button("Estimate 13% fees") { fees = dollars(((amount(gross) ?? 0) * 13 + 50) / 100) }
            if let price = amount(gross), let costs = amount(fees) {
                LabeledContent("Net",value:usd(price-costs))
                if let basis = original.paid { LabeledContent("Profit",value:usd(price-costs-basis * units)) }
            }
        }
    }

    func save() {
        if selling, let price = amount(gross),let costs = amount(fees) {
            if store.change({ $0.sell(original.id,quantity:units,gross:price,fees:costs) }) { dismiss() }
        } else if !selling {
            lot.value = lot.condition == "Graded" ? amount(estimate) : nil
            lot.paid = amount(paid)
            if lot.binder.isEmpty { lot.binder = "Main" }
            if store.change({ $0.add(lot) }) { dismiss() }
        }
    }
}

struct LibraryScreen: View {
    @EnvironmentObject private var store: Store
    @State private var filter = 0
    @State private var binder = ""
    @State private var editing: Lot?
    @State private var byPrice = false
    @State private var settings = false
    @State private var search = ""

    func total(_ lot: Lot) -> Int? {
        store.catalog.items[lot.product]?.quote(lot).map { $0 * lot.count }
    }
    var filtered: [Lot] {
        let counts = store.book.lots.filter{binder.isEmpty || $0.binder==binder}.reduce(into:[[String]:Int]()) { $0[$1.identity,default:0] += $1.count }
        return store.book.lots.filter { lot in
            (binder.isEmpty || lot.binder == binder) && (filter != 1 || counts[lot.identity,default:0] > 1) &&
            (search.isEmpty || store.catalog.items[lot.product]?.key.localizedCaseInsensitiveContains(search) == true)
        }.sorted { byPrice ? (total($0) ?? 0) > (total($1) ?? 0) : $0.added > $1.added }
    }

    var body: some View {
        let lots = filtered
        List {
            if filter != 2 { overview(lots) }
            if filter==0 && (!store.book.lots.isEmpty || store.onlineBook?.marks?.isEmpty==false) { PortfolioHistory() }
            Picker("Show",selection:$filter) {
                Text("Holdings").tag(0); Text("Duplicates").tag(1); Text("Sales").tag(2)
            }.pickerStyle(.segmented).listRowBackground(Color.clear).listRowInsets(EdgeInsets())
            if filter == 2 { sales }
            else {
                if lots.isEmpty {
                    ContentUnavailableView {
                        Label("No copies here",systemImage:"square.stack.3d.up")
                    } description: {
                        Text("Scan cards, add from search or switch binders.")
                    } actions: { Button("Open scanner") { store.route = 2 } }
                }
                if filter==1{
                    let groups=Dictionary(grouping:lots,by:{$0.identity})
                    let first=lots.filter{groups[$0.identity]?.first?.id==$0.id}
                    ForEach(first){lot in
                        if let card=store.catalog.items[lot.product],let copies=groups[lot.identity]{
                            NavigationLink{DetailScreen(item:card,variant:lot.variant)}label:{
                                let count=copies.reduce(0){$0+$1.count}
                                let prices=copies.compactMap{total($0)}
                                let amount=prices.count==copies.count ? usd(prices.reduce(0,+)) : "—"
                                ItemRow(item:card,note:"\(count) × "+lot.variant+" · "+(lot.grade.isEmpty ? lot.condition : lot.grade),value:amount)
                            }
                        }
                    }
                }else{
                ForEach(lots) { lot in
                    if let card = store.catalog.items[lot.product] {
                        NavigationLink { DetailScreen(item:card,variant:lot.variant) } label: {
                            VStack(alignment:.leading){
                                ItemRow(item:card,note:lot.info+" · "+lot.variant,value:total(lot).map { usd($0) } ?? "—")
                                Text("Inspect & prices").font(.caption.bold()).foregroundStyle(Color.ember)
                            }
                        }.buttonStyle(.plain)
                        .swipeActions(edge:.trailing){Button("Edit or sell"){editing=lot}.tint(Color.ember)}
                        .swipeActions(edge:.leading) {
                            Button { store.toggle(card) } label: { Label("Watch",systemImage:"star") }.tint(.ember)
                        }
                        .contextMenu {
                            NavigationLink { DetailScreen(item:card,variant:lot.variant) } label: { Label("View card",systemImage:"chart.xyaxis.line") }
                            Button {editing=lot} label: { Label("Edit or sell",systemImage:"pencil") }
                        }
                    }
                }
            }
        }
        }
        .navigationTitle("Collection").searchable(text:$search,prompt:"Filter your cards")
        .toolbar {
            ToolbarItem(placement:.topBarLeading) {
                Menu {
                    NavigationLink { TradeScreen() } label: { Label("Trade desk",systemImage:"arrow.left.arrow.right") }
                    NavigationLink { SetsScreen() } label: { Label("Set library",systemImage:"square.grid.2x2") }
                    if !lots.isEmpty { ShareLink(item:saleList(lots)) { Label("Share sale list",systemImage:"square.and.arrow.up") } }
                    Button("Settings & backups") { settings = true }
                } label: { Image(systemName:"ellipsis.circle") }.accessibilityLabel("More")
            }
            ToolbarItem(placement:.topBarTrailing) {
                Button { store.route = 4 } label: { Image(systemName:"plus") }.accessibilityLabel("Add from search")
            }
        }
        .sheet(item:$editing) { LotEditor(original:$0).presentationDetents([.medium,.large]) }
        .sheet(isPresented:$settings) { SettingsScreen() }
    }

    func saleList(_ lots: [Lot]) -> String {
        lots.compactMap { lot -> String? in
            guard let card = store.catalog.items[lot.product] else { return nil }
            let condition = lot.condition == "Graded" ? lot.grade : lot.condition
            return "\(lot.count) × \(card.name) · \(card.caption) · \(condition) · \(usd(card.quote(lot))) each"
        }.joined(separator:"\n")
    }

    func overview(_ lots: [Lot]) -> some View {
        let prices = lots.compactMap { total($0) }
        let gain = lots.compactMap { lot -> Int? in
            guard let price = total(lot),let paid = lot.paid else { return nil }
            return price - lot.count * paid
        }
        return VStack(alignment:.leading,spacing:10) {
            Text("Market value").font(.subheadline).foregroundStyle(.secondary)
            Text(usd(prices.reduce(0,+))).font(.largeTitle.bold()).monospacedDigit().contentTransition(.numericText())
            Text("\(lots.reduce(0) { $0 + $1.count }) copies · \(usd(gain.isEmpty ? nil : gain.reduce(0,+))) gain on known costs")
                .font(.footnote).foregroundStyle(.secondary)
            if lots.count > prices.count { Text("\(lots.count - prices.count) unpriced entries excluded").font(.caption) }
            Divider()
            HStack {
                Menu {
                    Button("All binders") { binder = "" }
                    ForEach(Set(store.book.lots.map { $0.binder }).sorted(),id:\.self) { name in Button(name) { binder = name } }
                } label: { Label(binder.isEmpty ? "All binders" : binder,systemImage:"books.vertical") }
                Spacer()
                Button(byPrice ? "Highest value" : "Latest first") { byPrice.toggle() }
            }.font(.subheadline.bold()).buttonStyle(.borderless)
        }.padding(.vertical,8)
    }

    @ViewBuilder var sales: some View {
        if store.book.sales.isEmpty { ContentUnavailableView("No sales yet",systemImage:"tag",description:Text("Select a holding to record a sale.")) }
        else {
            LabeledContent("Net proceeds",value:usd(store.book.sales.reduce(0) { $0 + $1.net }))
            ForEach(store.book.sales) { sale in
                if let item = store.catalog.items[sale.lot.product] {
                    VStack(alignment:.trailing) {
                        ItemRow(item:item,note:"\(sale.lot.count) sold · \(usd(sale.profit)) profit",value:usd(sale.net))
                        Button("Undo sale") { store.change { $0.undo(sale) } }.font(.caption.bold()).buttonStyle(.borderless)
                    }
                }
            }
        }
    }
}

struct WatchScreen: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        let reached = Set(store.reached.map { $0.id })
        let cards = store.book.watch.keys.compactMap { Int($0) }.sorted().compactMap { store.catalog.items[$0] }
        List {
            if cards.isEmpty {
                ContentUnavailableView("No saved cards",systemImage:"star",description:Text("Star a product to follow it and set a target price."))
                Button("Browse catalog") { store.route = 4 }
            }
            if !reached.isEmpty {
                Section("Target reached") { ForEach(store.reached) { ProductLink(item:$0) } }
            }
            Section("Watching") {
                ForEach(cards.filter { !reached.contains($0.id) }) { card in
                    let target = store.book.watch[String(card.id)] ?? 0
                    ProductLink(item:card,note:target > 0 ? "Target " + usd(target) : card.caption)
                        .swipeActions { Button("Remove",role:.destructive) { store.toggle(card) } }
                }
            }
        }.navigationTitle("Watchlist").refreshable { await store.refresh() }
    }
}


extension Lot {
    var identity:[String] {[String(product),variant,condition,grade.trimmingCharacters(in:.whitespacesAndNewlines).uppercased()]}
}
struct TradeScreen:View {
    @EnvironmentObject private var store:Store
    var body:some View {
        List{
            NavigationLink {AccountScreen()} label:{Label(store.onlineBook==nil ? "Sign in to trade" : "Friends, sharing & offers",systemImage:"person.2")}
            if let snap=store.onlineBook{
                Section("New offer"){
                    let contacts=snap.friends.filter{$0.status=="friends"}
                    if contacts.isEmpty{Text("Add a friend by code and share your binder to send an offer.")}
                    ForEach(contacts){f in
                        NavigationLink {FriendBinder(code:f.code)} label:{LabeledContent(f.code,value:"\(f.cards.count) shared")}
                    }
                }
                Section("Offers"){
                    if snap.trades.isEmpty{Text("No offers yet.")}
                    ForEach(snap.trades){offer in
                        NavigationLink {TradeReceipt(offerID:offer.id)} label:{
                            VStack(alignment:.leading,spacing:6){
                                Text(offer.code+" · "+offer.stage.capitalized).bold()
                                Text((offer.outgoing ? "Sent" : "Received")+" · \(offer.giving?.count ?? 1) for \(offer.receiving?.count ?? 1)").font(.caption)
                            }
                        }
                    }
                }
            }
        }.navigationTitle("Trade desk").refreshable{await store.syncAccount()}
    }
}
struct TradeReceipt:View{
    @EnvironmentObject private var store:Store
    let offerID:String
    @State private var confirm=false
    private func run(_ action:String){
        Task{await store.syncAccount(action,["id":offerID])}
    }
    private func side(_ title:String,_ cards:[PublicCard])->some View{
        Section(title){
            ForEach(cards){c in
                if let item=store.catalog.items[c.product]{
                    NavigationLink{DetailScreen(item:item,variant:c.variant)}label:{
                        ItemRow(item:item,note:c.summary,value:usd(c.tradePrice(item)))
                    }
                }else{Text("Unknown product · "+String(c.product))}
            }
        }
    }
    var body:some View{
        List{
            if let snap=store.onlineBook,let t=snap.trades.first(where:{$0.id==offerID}){
                let outgoing=t.giving ?? [t.give]
                let incoming=t.receiving ?? [t.take]
                LabeledContent(t.code,value:t.stage.capitalized)
                side("You give",t.outgoing ? outgoing : incoming)
                side("You receive",t.outgoing ? incoming : outgoing)
                Section{
                    if !t.outgoing && t.stage=="proposed"{Button("Accept offer"){run("accept")}}
                    if t.stage=="accepted"{
                        if t.confirmed{Text("Waiting for your friend")}
                        else{Button("Confirm exchange"){confirm=true}}
                    }
                    if ["accepted","proposed"].contains(t.stage){
                        Button(t.outgoing ? "Cancel offer" : "Decline offer",role:.destructive){run("cancel")}
                    }
                }.disabled(store.syncing || snap.pending != nil || store.conflict != nil)
                if !store.cloudMessage.isEmpty{Text(store.cloudMessage)}
            }else{Text("This offer is unavailable.")}
        }.navigationTitle("Trade details")
        .confirmationDialog("Have you exchanged these cards? Both collections change once both collectors confirm.",isPresented:$confirm,titleVisibility:.visible){
            Button("Confirm exchange"){run("confirm")}
        }
    }
}
struct PortfolioMark:Codable,Equatable {
    var day:String
    var raw=0,graded=0,sealed=0,missing=0
    func value(_ mode:Int)->Int{
        switch mode{case 1:return raw;case 2:return graded;case 3:return sealed;default:return raw+graded+sealed}
    }
}
struct PortfolioHistory:View {
    @EnvironmentObject private var store:Store
    @State private var mode=0
    @State private var local:[PortfolioMark]=[]
    private let guestKey="portfolio.history.v1"
    private var today:PortfolioMark {
        var mark=PortfolioMark(day:Catalog.dayFormatter().string(from:Date()))
        for lot in store.book.lots {
            guard let item=store.catalog.items[lot.product],let price=item.quote(lot) else{mark.missing+=lot.count;continue}
            if lot.condition=="Graded"{mark.graded+=price*lot.count}
            else if item.type == .sealed{mark.sealed+=price*lot.count}
            else{mark.raw+=price*lot.count}
        }
        return mark
    }
    private func save(_ mark:PortfolioMark)async{
        guard !store.catalog.items.isEmpty,!store.syncing,store.catalog.timestamp.timeIntervalSinceNow > -115200 else{return}
        if let snap=store.onlineBook{
            guard snap.pending==nil,snap.marks?.last != mark,store.conflict==nil else{return}
            await store.syncAccount("mark",["rev":snap.rev,"raw":mark.raw,"sealed":mark.sealed,"graded":mark.graded,"missing":mark.missing])
        }else if store.member==nil{
            let old=(try? JSONDecoder().decode([PortfolioMark].self,from:UserDefaults.standard.data(forKey:guestKey) ?? Data())) ?? []
            local=Array((old.filter{$0.day<mark.day}+[mark]).suffix(730))
            UserDefaults.standard.set(try? JSONEncoder().encode(local),forKey:guestKey)
        }
    }
    var body:some View{
        let mark=today
        let past=store.onlineBook?.marks ?? (store.member==nil ? local : [])
        let f=Catalog.dayFormatter()
        let line:[Sample]=(past.filter{$0.day<mark.day}+[mark]).compactMap{m in
            guard let date=f.date(from:m.day) else{return nil}
            return Sample(date:date,cents:m.value(mode))
        }
        return VStack(alignment:.leading,spacing:12){
            Text("All binders · "+usd(mark.value(mode))).font(.headline)
            Picker("Value",selection:$mode){
                Text("Total").tag(0);Text("Raw").tag(1);Text("Graded").tag(2);Text("Sealed").tag(3)
            }.pickerStyle(.segmented)
            HistoryChart(data:line).id(mode)
            Text((store.onlineBook==nil ? "Saved on this device when viewed. " : "Automatic daily snapshots. ")+"Graded copies use your saved estimates. \(mark.missing) unpriced copies excluded.").font(.caption).foregroundStyle(.secondary)
        }.task(id:"\(mark.day)-\(mark.raw)-\(mark.sealed)-\(mark.graded)-\(mark.missing)-\(store.onlineBook?.code ?? "guest")-\(store.onlineBook?.rev ?? 0)"){
            await save(mark)
        }
    }
}
