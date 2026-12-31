import SwiftUI
import UniformTypeIdentifiers

struct Lot: Codable, Identifiable {
    var id = UUID().uuidString
    var product: Int
    var variant: String
    var condition: String
    var grade = ""
    var value: Int?
    var paid: Int?
    var count = 1
    var binder = "Main"
    var added = Int(Date().timeIntervalSince1970 * 1000)

    init(_ item: Item, variant: String? = nil) {
        product = item.id
        self.variant = variant ?? item.variants[0].id
        condition = item.type == .sealed ? "Sealed" : "NM"
    }
    var info: String { "\(count) × \(condition == "Graded" ? grade : condition) · \(binder)" }
    var valid: Bool {
        (1...9999).contains(count) && (0..<1_000_000_000).contains(paid ?? 0) &&
            (0..<1_000_000_000).contains(value ?? 0) && product > 0 &&
            ["NM","LP","MP","HP","DMG","Sealed","Graded"].contains(condition)
    }
}

struct Sale: Codable, Identifiable {
    var id = UUID().uuidString
    var lot: Lot
    var gross: Int
    var fees: Int
    var date = Int(Date().timeIntervalSince1970 * 1000)
    var net: Int { gross - fees }
    var profit: Int? { lot.paid.map { net - $0 * lot.count } }
}

struct Book: Codable {
    var version = 1
    var still:Bool?
    var pins:[String]?
    var theme:String?
    mutating func togglePin(_ id:String) {
        var saved = pins ?? []
        if saved.contains(id) { saved.removeAll { $0 == id } }
        else { saved.append(id) }
        pins = saved
    }
    var lots: [Lot] = []
    var watch: [String:Int] = [:]
    var sales: [Sale] = []

    static func decode(_ data: Data) throws -> Book {
        let b = try JSONDecoder().decode(Book.self, from:data)
        guard b.version == 1, b.lots.allSatisfy({ $0.valid }), Set(b.lots.map { $0.id }).count == b.lots.count,
              b.sales.allSatisfy({ $0.lot.valid && (0..<1_000_000_000).contains($0.gross) && (0..<1_000_000_000).contains($0.fees) }),
              b.watch.allSatisfy({ Int($0.key) != nil && (0..<1_000_000_000).contains($0.value) }) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        return b
    }
    func copies(_ item: Int) -> Int {
        lots.filter { $0.product == item }.reduce(0) { $0 + $1.count }
    }
    mutating func add(_ lot: Lot) {
        if let index = lots.firstIndex(where: { $0.id == lot.id }) { lots[index] = lot }
        else { lots.insert(lot, at:0) }
    }
    mutating func sell(_ id: String, quantity: Int, gross: Int, fees: Int) {
        guard let index = lots.firstIndex(where: { $0.id == id }), quantity > 0,
              quantity <= lots[index].count, gross >= 0, fees >= 0 else { return }
        var lot = lots[index]
        lot.count = quantity
        sales.insert(Sale(lot:lot,gross:gross,fees:fees),at:0)
        lots[index].count -= quantity
        if lots[index].count == 0 { lots.remove(at:index) }
    }
    mutating func undo(_ sale: Sale) {
        guard sales.contains(where: { $0.id == sale.id }) else { return }
        sales.removeAll { $0.id == sale.id }
        var copy = sale.lot
        copy.id = UUID().uuidString
        lots.insert(copy,at:0)
    }
}

struct Backup: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var book: Book
    init(_ book: Book) { self.book = book }
    init(configuration: ReadConfiguration) throws {
        book = try Book.decode(configuration.file.regularFileContents ?? Data())
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: try JSONEncoder().encode(book))
    }
}

@MainActor final class Store: ObservableObject {
    @Published var catalog = Catalog()
    @Published var checkedGrades:[String:GuideData.Grade]=[:]
    func grade(_ id:Int)->GuideData.Grade? {
        checkedGrades[String(id)] ?? catalog.guide.grades[String(id)]
    }
    @Published var book = Book()
    @Published var working = false
    @Published var failure: String?
    @Published var route = 0
    @Published var feedback = 0
    @Published var tray: [Int] = [] {
        didSet { UserDefaults.standard.set(tray,forKey:"review") }
    }
    @Published var member:MemberSession?
    @Published var onlineBook:MemberLibrary?
    @Published var conflict:MemberLibrary?
    @Published var syncing=false
    @Published var cloudMessage=""
    var path: URL { URL.documentsDirectory.appending(path:"comps.json") }
    private var locked = false

    func start() async {
        guard catalog.items.isEmpty && !working else { return }
        working = true
        defer { working = false }
        do {
            let feed = try await Task.detached(priority:.userInitiated) { try Catalog.snapshot() }.value
            catalog = feed
            if let data=try? Data(contentsOf:Catalog.cache.appending(path:"grade-cache.json")),
               let guide=try? JSONDecoder().decode(GuideData.self,from:data),
               guide.grades.count>=catalog.guide.grades.count,guide.slots != nil {catalog.guide=guide}
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("--smoke") {
                try smokeCheck(feed)
                var test = ["Loaded \(feed.items.count) bundled products"]
                if ProcessInfo.processInfo.arguments.contains("--live") {
                    let next = try await Catalog.update(after:.distantPast)
                    if let latest = next {
                        catalog = latest
                        let readback = try Catalog.snapshot()
                        precondition(readback.items.count == latest.items.count)
                        test.append("Reopened \(readback.items.count) live products from disk")
                    }
                }
                let sample = catalog
                let recognized = await Task.detached {
                    var report:[String]=[]
                    for channel in [Channel.en,Channel.ja] {
                        var matches=0, wrong=0, missed=0, errors=0
                        for id in sample.picks[channel,default:[]] {
                            try? Data("Scanning \(id), \(matches) matched so far\n".utf8).write(to:URL.documentsDirectory.appending(path:"scan-progress"))
                            guard let url = Bundle.main.url(forResource:String(id),withExtension:"jpg",subdirectory:"art"),
                                  let bytes = try? Data(contentsOf:url),
                                  let scan = try? Recognizer.read(bytes,pockets:1,catalog:sample) else { errors += 1;continue }
                            if scan.ids.first == id { matches += 1 }
                            else if scan.ids.isEmpty { missed += 1 }
                            else { wrong += 1 }
                        }
                        report.append("\(channel.title): \(matches) correct, \(wrong) wrong, \(missed) missed, \(errors) errors")
                    }
                    return report
                }.value
                let guide=try JSONSerialization.jsonObject(with:Catalog.bundled("guide")) as? [String:Any]
                precondition(guide?["grades"] != nil)
                let nearby=try DGArea.around(32.96,-96.8385)
                precondition(!nearby.stores.isEmpty && nearby.stores.allSatisfy{$0.distance<=25 && $0.id != 4483})
                test.append("Near me switched away from 76134")
                verifyPlanner(catalog,book:book)
                test.append("CARDZ reference matching, set benchmarks, Collector lab, pack exclusions, expanded slots, portfolio totals, 2-for-1 offer, weekly PSA history, duplicate keys and Mass Entry passed")
                try StockAlerts.verifyAlerts()
                test.append("Restock filters passed")
                test.append(contentsOf:recognized)
                try Data(test.joined(separator:"\n").utf8).write(to:URL.documentsDirectory.appending(path:"smoke-ok"))
                return
            }
            #endif
        } catch { failure = "Couldn’t load the catalog. Try refreshing when online." }
        tray = (UserDefaults.standard.array(forKey:"review") as? [Int] ?? []).filter { (-12 ... -1).contains($0) || catalog.items[$0] != nil }
        if FileManager.default.fileExists(atPath:path.path) {
            do { book = try Book.decode(Data(contentsOf:path)) }
            catch {
                locked = true
                failure = "This library couldn’t be read. Writes are paused to protect it. Restore a valid backup in Settings."
            }
        }
        if !catalog.items.isEmpty {
            working = false
            await resumeAccount()
            await refresh(silent:true)
        } else {
            working = false
        }
    }

    private var lastGuideCheck=Date.distantPast
    func refreshGuide() async {
        guard !catalog.items.isEmpty,Date().timeIntervalSince(lastGuideCheck)>3600 else {return}
        lastGuideCheck=Date()
        guard let data=try? await Catalog.download(Catalog.host+"guide.json"),
              let next=try? JSONDecoder().decode(GuideData.self,from:data),
              next.slots != nil, next.grades.count>=catalog.guide.grades.count,!next.rates.isEmpty,
              next.packs.values.allSatisfy({ (1...144).contains($0.packs) && $0.retail>=0 }),
              next.grades.values.allSatisfy({$0.total>0 && $0.gems>=0 && $0.gems<=$0.total}),
              next.rates.values.allSatisfy({$0.count==5 && $0.allSatisfy{$0>=0}})
        else{lastGuideCheck = .distantPast;return}
        catalog.guide=next
        try? data.write(to:Catalog.cache.appending(path:"grade-cache.json"),options:.atomic)
    }
    func refresh(silent: Bool = false) async {
        guard !working else { return }
        working = true
        defer { working = false }
        do {
            let next = try await Catalog.update(after:catalog.timestamp)
            if let live = next {
                let guide=catalog.guide
                catalog = live
                catalog.guide=guide
            }
        } catch {
            if !silent { failure = "Update unavailable. The previous catalog is still saved." }
        }
    }

    @discardableResult
    func change(restoring: Bool = false, _ transform: (inout Book) -> Void) -> Bool {
        guard conflict==nil else {failure="Resolve the account conflict in Settings first.";return false}
        guard member != nil || !locked || restoring else { failure = "Restore a backup before changing this library."; return false }
        var next = book
        transform(&next)
        do {
            let data = try JSONEncoder().encode(next)
            _ = try Book.decode(data)
            if var current=onlineBook {
                current.book=next
                current.pending=UUID().uuidString
                try current.persist()
                onlineBook=current
                Task {await syncAccount()}
            } else {
                try data.write(to:path,options:[.atomic,.completeFileProtectionUnlessOpen])
                locked=false
            }
            book = next
            feedback += 1
            return true
        } catch {
            failure = "Changes couldn’t be saved. Check available storage."
            return false
        }
    }

    func toggle(_ card: Item) {
        let key = String(card.id)
        change { $0.watch[key] = $0.watch[key] == nil ? 0 : nil }
    }
    var reached: [Item] {
        book.watch.compactMap { key,target in
            guard let id = Int(key),let item = catalog.items[id],let price = item.price,
                  target > 0 && price <= target else { return nil }
            return item
        }
    }
}

#if DEBUG
extension Store {
    private func smokeCheck(_ feed: Catalog) throws {
        guard let card = feed.items[517045], card.price != nil else { fatalError("Catalog unavailable") }
        precondition(feed.search("umbreon 215/203",channel:.en).first?.id == 246723)
        precondition(feed.search("pikachu ex 132/106",channel:.ja).first?.id == 587699)
        precondition(feed.items[242436]?.type == .sealed)
        precondition(Recognizer.identify("Charizard ex 330 HP MEW 199/165",in:feed) == 517045)
        precondition(Recognizer.identify("energy 20 HP",in:feed) == nil)
        precondition(amount("150.01") == 15001 && amount("5.445") == nil)
        precondition(feed.series[card.id]?["holofoil"]?.lastDays(7).change != nil)
        var book = Book()
        var lot = Lot(card)
        lot.paid = 15001
        lot.count = 2
        book.add(lot)
        book.sell(lot.id,quantity:1,gross:27500,fees:3575)
        precondition(book.sales.first?.profit == 8924 && book.copies(card.id) == 1)
        let sale = book.sales[0]
        book.undo(sale)
        let checked = try Book.decode(JSONEncoder().encode(book))
        precondition(checked.copies(card.id) == 2 && checked.sales.isEmpty)
    }
}
#endif
