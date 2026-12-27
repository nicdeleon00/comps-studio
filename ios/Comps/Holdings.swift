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
        let counts = store.book.lots.reduce(into:[Int:Int]()) { $0[$1.product,default:0] += $1.count }
        return store.book.lots.filter { lot in
            (binder.isEmpty || lot.binder == binder) && (filter != 1 || counts[lot.product,default:0] > 1) &&
            (search.isEmpty || store.catalog.items[lot.product]?.key.localizedCaseInsensitiveContains(search) == true)
        }.sorted { byPrice ? (total($0) ?? 0) > (total($1) ?? 0) : $0.added > $1.added }
    }

    var body: some View {
        let lots = filtered
        List {
            if filter != 2 { overview(lots) }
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
                ForEach(lots) { lot in
                    if let card = store.catalog.items[lot.product] {
                        Button { editing = lot } label: {
                            ItemRow(item:card,note:lot.info,value:total(lot).map { usd($0) } ?? "—")
                        }.buttonStyle(.plain)
                        .swipeActions(edge:.leading) {
                            Button { store.toggle(card) } label: { Label("Watch",systemImage:"star") }.tint(.ember)
                        }
                        .contextMenu {
                            NavigationLink { DetailScreen(item:card,variant:lot.variant) } label: { Label("View card",systemImage:"chart.xyaxis.line") }
                            Button { editing = lot } label: { Label("Edit or sell",systemImage:"pencil") }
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

struct TradeScreen: View {
    @EnvironmentObject private var store: Store
    @State private var give: [Item] = []
    @State private var getItems: [Item] = []
    @State private var outgoing = ""
    @State private var incoming = ""
    @State private var selecting = false
    @State private var receiving = false
    var difference: Int { total(give,outgoing) - total(getItems,incoming) }
    func total(_ items: [Item], _ cash: String) -> Int { items.compactMap { $0.price }.reduce(amount(cash) ?? 0,+) }
    var incomplete: Bool {
        (give + getItems).contains { $0.price == nil } || [outgoing,incoming].contains { !$0.isEmpty && amount($0) == nil }
    }
    var body: some View {
        List {
            Section {
                Text(incomplete ? "Check missing prices and cash" : difference == 0 ? "Even trade" :
                        usd(abs(difference)) + (difference > 0 ? " in their favor" : " in your favor")).font(.headline)
                Text("Based on current raw or sealed prices. Your holdings stay unchanged.").font(.caption).foregroundStyle(.secondary)
            }
            side($give,cash:$outgoing,receive:false)
            side($getItems,cash:$incoming,receive:true)
            if !incomplete {
                ShareLink(item:summary(give,outgoing,"Giving") + "\n\n" + summary(getItems,incoming,"Receiving")) { Label("Share proposal",systemImage:"square.and.arrow.up") }
            }
        }
        .navigationTitle("Trade desk")
        .sheet(isPresented:$selecting) {
            NavigationStack {
                Finder { item in
                    if receiving { getItems.append(item) } else { give.append(item) }
                    selecting = false
                }
            }
        }
    }

    func summary(_ items: [Item], _ cash: String, _ name: String) -> String {
        let lines = items.map { $0.name + " · " + $0.caption + " · " + usd($0.price) }
        return ([name + " · " + usd(total(items,cash))] + lines + ["Cash " + usd(amount(cash) ?? 0)]).joined(separator:"\n")
    }

    func side(_ items: Binding<[Item]>,cash: Binding<String>,receive: Bool) -> some View {
        Section((receive ? "You get · " : "You give · ") + usd(total(items.wrappedValue,cash.wrappedValue))) {
            ForEach(Array(items.wrappedValue.enumerated()),id:\.offset) { _,item in ItemRow(item:item) }
                .onDelete { items.wrappedValue.remove(atOffsets:$0) }
            Button("Add product") { receiving = receive; selecting = true }
            TextField("Cash ($)",text:cash).keyboardType(.decimalPad)
        }
    }
}
