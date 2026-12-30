import SwiftUI
import Charts

extension Color {
    static let ember = Color(red:1,green:0.435,blue:0.225)
    static let gain = Color(red:0.14,green:0.74,blue:0.51)
    static let loss = Color(red:0.96,green:0.31,blue:0.38)
    static let surface = Color(uiColor:.secondarySystemGroupedBackground)
}

@main
struct CompsApp: App {
    @UIApplicationDelegateAdaptor(StockDelegate.self) private var delegate
    @StateObject private var store = Store()
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            Group {
                if store.catalog.items.isEmpty {
                    VStack(spacing:24) {
                        Image("Mark").resizable().scaledToFit().frame(width:80)
                        if store.working { ProgressView("Opening catalog") }
                        else { Button("Refresh prices") { Task { await store.refresh() } } }
                    }
                } else {
                    TabView(selection:$store.route) {
                        NavigationStack { DiscoverScreen() }.tag(0)
                            .tabItem { Label("Discover",systemImage:"safari") }
                        NavigationStack { LibraryScreen() }.tag(1)
                            .tabItem { Label("Collection",systemImage:"rectangle.stack") }
                        NavigationStack { ScanScreen() }.tag(2)
                            .tabItem { Label("Scan",systemImage:"viewfinder") }
                        NavigationStack { WatchScreen() }.tag(3)
                            .tabItem { Label("Watchlist",systemImage:"star") }
                        NavigationStack { Finder() }.tag(4)
                            .tabItem { Label("Search",systemImage:"magnifyingglass") }
                    }
                    .sensoryFeedback(.success,trigger:store.feedback)
                }
            }
            .environmentObject(store)
            .preferredColorScheme(store.book.theme == "dark" ? .dark : store.book.theme == "light" ? .light : nil)
            .tint(.ember)
            .task {
                await store.start()
                StockAlerts.shared.restore(store)
                if UIApplication.shared.applicationState == .active {
                    Task {
                        guard let data=try? await Catalog.download(Catalog.host+"guide.json"),
                              let next=try? JSONDecoder().decode(GuideData.self,from:data),
                              !next.grades.isEmpty,!next.rates.isEmpty,
                              next.packs.values.allSatisfy({ (1...144).contains($0.packs) && $0.retail>=0 }),
                              next.grades.values.allSatisfy({$0.total>0 && $0.gems>=0 && $0.gems<=$0.total}),
                              next.rates.values.allSatisfy({$0.count==5 && $0.allSatisfy{$0>=0}})
                        else{return}
                        store.catalog.guide=next
                    }
                }
                var tick=0
                while !Task.isCancelled {
                    if tick%2==0 && UIApplication.shared.applicationState == .active {await StockAlerts.shared.check()}
                    tick+=1
                    do {try await Task.sleep(for:.seconds(30))} catch {break}
                    if UIApplication.shared.applicationState == .active {await store.syncAccount()}
                }
            }
            .onChange(of:phase) {
                if phase == .active {Task {await StockAlerts.shared.check()}}
            }
            .alert("Comps",isPresented:Binding(get:{ store.failure != nil },set:{ if !$0 { store.failure = nil } })) {
                Button("OK",role:.cancel) { }
            } message: { Text(store.failure ?? "") }
        }
    }
}

private final class ImageCache {
    static let shared = ImageCache()
    let images = NSCache<NSNumber, UIImage>()
    private init() { images.countLimit = 130; images.totalCostLimit = 36 * 1024 * 1024 }
    func image(_ id: Int) async -> UIImage? {
        let key = NSNumber(value:id)
        if let image = images.object(forKey:key) { return image }
        var bytes: Data?
        if let url = Bundle.main.url(forResource:String(id),withExtension:"jpg",subdirectory:"art") {
            bytes = try? Data(contentsOf:url)
        } else {
            bytes = try? await Catalog.download("https://tcgplayer-cdn.tcgplayer.com/product/\(id)_400w.jpg")
        }
        guard let bytes,let image = UIImage(data:bytes) else { return nil }
        images.setObject(image,forKey:key,cost:Int(image.size.width * image.size.height * 4))
        return image
    }
}

struct Art: View {
    let item: Item
    @State private var image: UIImage?
    @State private var failed = false
    var body: some View {
        Color.clear.aspectRatio(5.0/7.0,contentMode:.fit)
            .overlay {
                GeometryReader { box in
                    ZStack {
                        if let image {
                            Image(uiImage:image).resizable().aspectRatio(contentMode:.fit)
                        } else if failed { Image(systemName:"photo").foregroundStyle(.secondary) }
                        else { ProgressView().controlSize(.small) }
                    }
                    .frame(width:box.size.width,height:box.size.height)
                    .background(item.type == .sealed ? Color.white : Color.gray.opacity(0.12))
                    .clipShape(RoundedRectangle(cornerRadius:box.size.width * 0.051))
                }
            }
            .accessibilityLabel(item.name)
            .task(id:item.id) {
                image = nil; failed = false
                let next = await ImageCache.shared.image(item.id)
                guard !Task.isCancelled else { return }
                image = next; failed = next == nil
            }
    }
}

struct Delta: View {
    let fraction: Double?
    var body: some View {
        if let fraction {
            HStack(spacing:2) {
                Image(systemName:fraction >= 0 ? "arrow.up.right" : "arrow.down.right")
                Text(abs(fraction).formatted(.percent.precision(.fractionLength(1))))
            }
            .monospacedDigit().font(.caption.bold()).foregroundStyle(fraction >= 0 ? Color.gain : Color.loss)
            .accessibilityElement(children:.ignore)
            .accessibilityLabel(fraction.formatted(.percent.precision(.fractionLength(1))))
        }
    }
}

struct StarButton: View {
    @EnvironmentObject var store: Store
    let item: Item
    var body: some View {
        let active = store.book.watch[String(item.id)] != nil
        Button { store.toggle(item) } label: {
            Image(systemName:active ? "star.fill" : "star")
                .foregroundStyle(active ? Color.ember : Color.primary)
                .frame(width:42,height:42).background(.gray.opacity(0.16),in:Circle())
        }
        .accessibilityLabel(active ? "Remove from watchlist" : "Add to watchlist")
        .buttonStyle(.plain)
    }
}

struct ItemRow: View {
    let item: Item
    var note: String? = nil
    var value: String? = nil
    var spark: [Sample] = []
    var body: some View {
        HStack(spacing:12) {
            Art(item:item).frame(width:40)
            VStack(alignment:.leading,spacing:4) {
                Text(item.short).font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(note ?? item.caption).font(.caption).foregroundStyle(.secondary).lineLimit(2)
            }
            Spacer(minLength:1)
            if spark.count > 1 {
                Chart(spark) { point in
                    LineMark(x:.value("Day",point.date),y:.value("Price",point.cents))
                        .lineStyle(StrokeStyle(lineWidth:1.6,lineJoin:.round))
                        .foregroundStyle((spark.change ?? 0) >= 0 ? Color.gain : Color.loss)
                }
                .chartYScale(domain:.automatic(includesZero:false))
                .chartXAxis(.hidden).chartYAxis(.hidden).frame(width:58,height:26)
                .accessibilityHidden(true)
            }
            VStack(alignment:.trailing,spacing:5) {
                Text(value ?? usd(item.price)).font(.subheadline.bold()).monospacedDigit()
                Delta(fraction:spark.change)
            }
        }
        .contentShape(Rectangle()).padding(.vertical,5)
    }
}

struct SectionTitle: View {
    let title: String
    let symbol: String
    init(_ title: String, _ symbol: String) { self.title = title; self.symbol = symbol }
    var body: some View {
        HStack(spacing:8) {
            Image(systemName:symbol).foregroundStyle(Color.ember)
            Text(title).font(.title3.bold()).tracking(-0.5)
        }.accessibilityAddTraits(.isHeader)
    }
}

struct ProductLink: View {
    let item: Item
    var note: String? = nil
    var value: String? = nil
    var spark: [Sample] = []
    var variant: String? = nil
    var body: some View {
        NavigationLink { DetailScreen(item:item,variant:variant) } label: {
            ItemRow(item:item,note:note,value:value,spark:spark)
        }
    }
}

struct ChaseTile: View {
    let item: Item
    var body: some View {
        NavigationLink { DetailScreen(item:item) } label: {
            VStack(alignment:.leading,spacing:5) {
                Art(item:item).shadow(color:.black.opacity(0.16),radius:6,y:4).padding(.bottom,5)
                Text(item.short).font(.subheadline.bold()).lineLimit(1)
                Text(item.set).font(.caption).lineLimit(1).foregroundStyle(.secondary)
                Text(usd(item.price)).font(.subheadline.bold()).monospacedDigit()
            }
        }.buttonStyle(.plain)
    }
}

struct Finder: View {
    @EnvironmentObject var store: Store
    @State private var text = ""
    @State private var filter: Channel?
    @State private var results: [Item] = []
    @State private var searching = false
    @State private var limit = 80
    var choose: ((Item)->Void)? = nil

    var body: some View {
        List {
            Picker("Product",selection:$filter) {
                Text("All").tag(nil as Channel?)
                ForEach(Channel.allCases) { c in Text(c.title).tag(Optional(c)) }
            }.pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            if choose == nil && text.isEmpty {
                NavigationLink { SetsScreen() } label: { Label("Browse sets",systemImage:"square.grid.2x2") }
                NavigationLink { TradeScreen() } label: { Label("Trade desk",systemImage:"arrow.left.arrow.right") }
            }
            Section(text.isEmpty ? "Collector picks" : "Matches") {
                if searching { ProgressView() }
                else if results.isEmpty { ContentUnavailableView.search(text:text) }
                ForEach(results) { item in
                    let count = store.book.copies(item.id)
                    let sub = item.caption + (count > 0 ? " · \(count) owned" : "")
                    if let choose {
                        Button { choose(item) } label: { ItemRow(item:item,note:sub) }.buttonStyle(.plain)
                    } else { ProductLink(item:item,note:sub) }
                }
                if results.count == limit { Button("Load more") { limit += 80 } }
            }
        }
        .navigationTitle(choose == nil ? "Search" : "Choose a product")
        .searchable(text:$text,prompt:"Card, set code or number")
        .task(id:"\(text):\(filter?.id ?? "*"):\(limit)") {
            searching = true
            let query = text, channel = filter, maxRows = limit, catalog = store.catalog
            if !query.isEmpty { try? await Task.sleep(for:.milliseconds(150)) }
            guard !Task.isCancelled else { return }
            let found = await Task.detached(priority:.userInitiated) {
                catalog.search(query,channel:channel,limit:maxRows)
            }.value
            if !Task.isCancelled { results = found; searching = false }
        }
    }
}
