import SwiftUI

struct Spotlight: View {
    @EnvironmentObject private var store: Store
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var size
    let item: Item
    var body: some View {
        let history = store.catalog.currentLine(item)
        ViewThatFits(in:.horizontal) {
            HStack(spacing:4) {
                copy(history).frame(minWidth:165,alignment:.leading)
                Spacer(minLength:0)
                image.frame(width:120).padding(.trailing,7)
            }
            VStack { image.frame(width:135); copy(history) }
        }
        .padding(.horizontal,18).padding(.vertical,30).padding(.bottom,14)
        .frame(maxWidth:.infinity,minHeight:248,alignment:.leading)
        .background {
            GeometryReader { size in
                Image("sunset").resizable().scaledToFill()
                    .frame(width:size.size.width,height:size.size.height).clipped()
                    .overlay(LinearGradient(colors:[.black.opacity(0.76),.black.opacity(0.43),.clear],startPoint:.leading,endPoint:.trailing))
            }
        }
        .environment(\.colorScheme,.dark)
        .clipShape(RoundedRectangle(cornerRadius:22,style:.continuous))
    }

    var image: some View {
        NavigationLink { DetailScreen(item:item) } label: {
            Art(item:item).shadow(color:.black.opacity(0.54),radius:12,y:11)
                .rotationEffect(.degrees(reduced ? 0 : 9))
        }.buttonStyle(.plain)
    }
    func copy(_ points: [Sample]) -> some View {
        VStack(alignment:.leading,spacing:5) {
            Label("SPOTLIGHT",systemImage:"sparkles").font(.caption2.bold()).tracking(1.5).foregroundStyle(Color(red:1,green:0.65,blue:0.45))
            Text(item.short).font(.title.bold()).tracking(-1).lineLimit(2).minimumScaleFactor(0.77).padding(.top,9)
            Text(item.caption).font(.caption).foregroundStyle(.white.opacity(0.86))
            HStack(spacing:6) {
                Text(usd(item.price)).font(.title3.bold()).monospacedDigit()
                Delta(fraction:points.lastDays(7).change)
            }.minimumScaleFactor(0.8).padding(.vertical,7)
            HStack {
                NavigationLink { DetailScreen(item:item) } label: {
                    HStack { Text("View card"); Image(systemName:"arrow.up.right") }
                        .font(.subheadline.bold()).padding(.horizontal,13).frame(minHeight:42)
                        .background(Color.ember,in:RoundedRectangle(cornerRadius:12)).foregroundStyle(.black)
                }
                StarButton(item:item)
            }
        }.foregroundStyle(.white)
    }
}

struct DiscoverScreen: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var channel = Channel.en
    @State private var range = 30
    @State private var settings = false
    @State private var expanded = false
    @ScaledMetric private var cardWidth: CGFloat = 142
    var body: some View {
        ScrollView {
            LazyVStack(alignment:.leading,spacing:24) {
                if typeSize.isAccessibilitySize {
                    if let first = store.catalog.featured.first, let item = store.catalog.items[first] {
                        Spotlight(item:item).padding(.horizontal)
                    }
                } else {
                    TabView {
                        ForEach(store.catalog.featured,id:\.self) { id in
                            if let item = store.catalog.items[id] { Spotlight(item:item).padding(.horizontal) }
                        }
                    }
                    .tabViewStyle(.page).frame(height:typeSize > .large ? 320 : 258)
                }
                VStack(alignment:.leading,spacing:15) {
                    HStack {
                        SectionTitle("Chase cards","flame")
                        Spacer()
                        Menu {
                            Picker("Product",selection:$channel) {
                                ForEach(Channel.allCases) { Text($0.title).tag($0) }
                            }
                        } label: {
                            HStack { Text(channel.title); Image(systemName:"chevron.down") }
                                .font(.caption.bold()).padding(9).background(Color.surface,in:Capsule())
                        }
                    }.padding(.horizontal)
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
                }.padding().background(Color.surface,in:RoundedRectangle(cornerRadius:20)).padding(.horizontal)
                VStack(alignment:.leading,spacing:14) {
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
        .background(Color(uiColor:.systemGroupedBackground))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement:.topBarLeading) {
                HStack(spacing:4) {
                    Image("Mark").resizable().frame(width:33,height:33)
                    Text("Comps").font(.system(.title2,design:.rounded,weight:.black)).tracking(-0.9)
                }
            }
            ToolbarItemGroup(placement:.topBarTrailing) {
                Button { store.route = 3 } label: { Image(systemName:store.reached.isEmpty ? "bell" : "bell.badge.fill") }.accessibilityLabel("Price alerts")
                Button { settings = true } label: { Image(systemName:"gearshape") }.accessibilityLabel("Settings")
            }
        }
        .sheet(isPresented:$settings) { SettingsScreen() }
        .refreshable { await store.refresh() }
    }
}

struct SetsScreen: View {
    @EnvironmentObject private var store: Store
    @State private var search = ""
    var body: some View {
        let owned = Set(store.book.lots.map { $0.product })
        List {
            ForEach(store.catalog.covers,id:\.self) { id in
                if let card = store.catalog.items[id], search.isEmpty || (card.set + card.code).localizedCaseInsensitiveContains(search) {
                    let ids = (store.catalog.sets[card.setID] ?? []).filter { store.catalog.items[$0]?.type != .sealed }
                    let count = ids.filter { owned.contains($0) }.count
                    NavigationLink { SetDetail(cover:card) } label: {
                        HStack(spacing:16) {
                            Art(item:card).frame(width:47).rotationEffect(.degrees(-6))
                            VStack(alignment:.leading,spacing:6) {
                                Text(card.set).font(.headline)
                                ProgressView(value:Double(count),total:Double(max(1,ids.count)))
                                Text("\(card.type == .ja ? "JP" : "EN") · \(count) of \(ids.count)").font(.caption).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical,6)
                    }
                }
            }
        }.searchable(text:$search,prompt:"Set or abbreviation").navigationTitle("Set library")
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
                Picker("Show",selection:$selection) {
                    Text("Cards").tag(0); Text("Missing").tag(1); Text("Owned").tag(2); Text("Sealed").tag(3)
                }.pickerStyle(.segmented)
                if groups[selection].isEmpty { ContentUnavailableView("No products here",systemImage:"square.grid.2x2") }
                LazyVGrid(columns:[GridItem(.adaptive(minimum:132),spacing:14)],spacing:20) {
                    ForEach(groups[selection]) { item in
                        ChaseTile(item:item).overlay(alignment:.topTrailing) {
                            if owned.contains(item.id) { Image(systemName:"checkmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(.white,Color.gain).padding(6) }
                        }
                    }
                }
            }.padding()
        }.navigationTitle(cover.set).navigationBarTitleDisplayMode(.inline)
    }
}
