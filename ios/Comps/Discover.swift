import SwiftUI
import SafariServices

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
    @State private var stockOpen = false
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
                    Button { store.route = 3 } label: {
                        Image(systemName:store.reached.isEmpty ? "bell" : "bell.badge.fill")
                            .frame(width:40,height:44)
                    }.accessibilityLabel("Price alerts")
                    Button { settings = true } label: { Image(systemName:"gearshape").frame(width:34,height:44) }.accessibilityLabel("Settings")
                }.foregroundStyle(.primary).padding(.horizontal,17)
                if Date().timeIntervalSince(store.catalog.timestamp) > 129600 {
                    Text("Saved prices · \(store.catalog.timestamp.formatted(date:.abbreviated,time:.omitted))").font(.caption).padding(.horizontal)
                }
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
                    Button { stockOpen = true } label: { SectionTitle("Dollar General · 76134","storefront") }
                        .sheet(isPresented:$stockOpen) { StockSheet().ignoresSafeArea() }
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
        .sheet(isPresented:$settings) { SettingsScreen() }
        .refreshable { await store.refresh() }
    }
}

struct SetsScreen: View {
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
                    NavigationLink { SetDetail(cover:card) } label: {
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
        }.searchable(text:$search,prompt:"Set or abbreviation").navigationTitle("Set library")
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

private struct StockSheet:UIViewControllerRepresentable {
    func makeUIViewController(context:Context) -> SFSafariViewController {
        SFSafariViewController(url:URL(string:"https://comps-studio.keenwave262144.chatgpt.site/#stock")!)
    }
    func updateUIViewController(_ uiViewController:SFSafariViewController, context:Context) {}
}
