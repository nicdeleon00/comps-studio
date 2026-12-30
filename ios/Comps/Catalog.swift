import Foundation

enum Channel: String, CaseIterable, Identifiable {
    case en, ja, sealed
    var id: String { rawValue }
    var title: String {
        switch self { case .en: return "English"; case .ja: return "Japanese"; case .sealed: return "Sealed" }
    }
}

func usd(_ cents: Int?) -> String {
    guard let cents else { return "—" }
    return (Decimal(cents) / 100).formatted(.currency(code: "USD").locale(Locale(identifier: "en_US")))
}

func amount(_ text: String) -> Int? {
    let s = text.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: ".")
    guard s.range(of: #"^[0-9]{1,7}([.][0-9]{0,2})?$"#, options: .regularExpression) != nil,
          let d = Decimal(string: s, locale: Locale(identifier: "en_US_POSIX")) else { return nil }
    return NSDecimalNumber(decimal: d * 100).intValue
}

func dollars(_ value: Int?) -> String {
    guard let value else { return "" }
    return NSDecimalNumber(decimal: Decimal(value) / 100).stringValue
}

private func pennies(_ raw: Any?) -> Int? {
    guard let value = raw as? NSNumber else { return nil }
    return NSDecimalNumber(decimal: value.decimalValue * 100).rounding(accordingToBehavior: rounding).intValue
}
private let rounding = NSDecimalNumberHandler(roundingMode: .plain, scale: 0,
    raiseOnExactness: false, raiseOnOverflow: false, raiseOnUnderflow: false, raiseOnDivideByZero: false)

struct PrintRun: Identifiable {
    var id: String
    var market: Int?
    var changes: Double?
    var conditions: [String: Int] = [:]
    var label: String {
        id.replacingOccurrences(of: #"([a-z0-9])([A-Z])"#, with: "$1 $2", options: .regularExpression).capitalized
    }
}

struct Item: Identifiable {
    var id: Int
    var name: String
    var setID: String
    var set: String
    var code: String
    var number: String
    var rarity: String
    var type: Channel
    var variants: [PrintRun]
    var key: String
    var price: Int? { variants.first?.market }
    var short: String { name.components(separatedBy: " (").first ?? name }
    var caption: String {
        [type == .ja ? "JP" : "", set, number].filter { !$0.isEmpty }.joined(separator: " · ")
    }
    func quote(_ lot: Lot) -> Int? {
        if lot.condition == "Graded" { return lot.value }
        guard let run = variants.first(where: { $0.id == lot.variant }) else { return nil }
        return ["Sealed","NM"].contains(lot.condition) ? run.market : run.conditions[lot.condition]
    }
}

struct Sample: Identifiable {
    let date: Date
    let cents: Int
    var id: Date { date }
}

extension Array where Element == Sample {
    func lastDays(_ days: Int) -> [Sample] {
        guard days > 0, let last else { return self }
        let start = last.date.addingTimeInterval(-Double(days) * 86400)
        return filter { $0.date >= start }
    }
    var change: Double? {
        guard count > 1, let first, let last, first.cents > 0 else { return nil }
        return Double(last.cents - first.cents) / Double(first.cents)
    }
}

struct OfferPrice: Identifiable {
    let id: String
    let market: Int?
    let low: Int?
}

struct Bargain: Identifiable {
    let item: Int
    let variant: String
    let ask: Int
    let discount: Double
    var id: String { String(item) + variant }
}

func simplified(_ text: String) -> String {
    text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US"))
        .lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted)
        .filter { !$0.isEmpty }.joined(separator: " ")
}

struct Catalog {
    typealias Object = [String: Any]
    var items: [Int: Item] = [:]
    var numbers: [String:[Int]] = [:]
    var order: [Int] = []
    var sets: [String: [Int]] = [:]
    var featured: [Int] = []
    var movers: [Int] = []
    var picks: [Channel: [Int]] = [:]
    var covers: [Int] = []
    var deals: [Bargain] = []
    var series: [Int: [String: [Sample]]] = [:]
    var timestamp = Date.distantPast
    var release = ""
    var guide=GuideData.shared

    func currentLine(_ item: Item) -> [Sample] {
        guard let line = series[item.id]?[item.variants[0].id],let end = line.last?.date,
              floor(end.timeIntervalSince1970 / 86400) == floor(timestamp.timeIntervalSince1970 / 86400) else { return [] }
        return line
    }

    func search(_ query: String, channel: Channel?, limit: Int = 100) -> [Item] {
        let phrase = simplified(query)
        guard !phrase.isEmpty else { return (picks[channel ?? .en] ?? []).compactMap { items[$0] } }
        let words = phrase.split(separator: " ").map(String.init)
        var matches: [(Item, Int)] = []
        for id in order {
            guard let p = items[id], channel == nil || p.type == channel,
                  words.allSatisfy({ p.key.contains($0) }) else { continue }
            let number = p.number.components(separatedBy: "/").first ?? ""
            var rank = p.key.hasPrefix(words[0]) ? 10 : 0
            if !number.isEmpty && words.contains(number) { rank += 20 }
            if p.short.lowercased() == phrase { rank += 15 }
            if p.type == .en { rank += 2 }
            if p.set.contains("Jumbo") { rank -= 5 }
            matches.append((p, rank))
        }
        matches.sort { a, b in
            if a.1 == b.1 { return (a.0.price ?? 0) > (b.0.price ?? 0) }
            return a.1 > b.1
        }
        return matches.prefix(limit).map { $0.0 }
    }

    static let host = "https://nicdeleon00.github.io/comps-studio/feed/"
    static let files = ["index","index-ja","sealed","deals","board"]
    static var cache: URL { URL.cachesDirectory.appending(path: "Market", directoryHint: .isDirectory) }

    static func snapshot() throws -> Catalog {
        let active = try? String(contentsOf:cache.appending(path:"active"),encoding:.utf8)
        let folder = active.map { cache.appending(path:$0) } ?? cache
        let cached = files.map { folder.appending(path: $0 + ".json") }
        if let data = try? cached.map({ try Data(contentsOf: $0) }),
           var catalog = try? parse(data) {
            catalog.release = (try? String(contentsOf:folder.appending(path:"release"),encoding:.utf8)) ?? ""
            return catalog
        }
        return try parse(files.map { try bundled($0) })
    }

    static func bundled(_ key: String) throws -> Data {
        guard let file = Bundle.main.url(forResource: key, withExtension: "json", subdirectory: "feed") else { throw CocoaError(.fileNoSuchFile) }
        return try Data(contentsOf: file)
    }

    static func download(_ url: String) async throws -> Data {
        guard let endpoint = URL(string: url) else { throw URLError(.badURL) }
        let (data,response) = try await URLSession.shared.data(for: URLRequest(url: endpoint, timeoutInterval: 18))
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }

    static func update(after timestamp: Date) async throws -> Catalog? {
        let status = try await download(host + "status.json")
        let manifest = try object(status)
        guard let release = manifest["release"] as? String,
              let updated = manifest["updatedAt"] as? NSNumber,
              release.range(of:"^[0-9]+-[0-9]+$",options:.regularExpression) != nil else { throw URLError(.badServerResponse) }
        if updated.doubleValue / 1000 <= timestamp.timeIntervalSince1970 { return nil }
        let payload = try await withThrowingTaskGroup(of:(Int,Data).self) { group in
            for (index,key) in files.enumerated() {
                group.addTask {
                    let bytes = try await download(host + key + ".json?release=" + release)
                    return (index,bytes)
                }
            }
            var results = Array(repeating:Data(),count:files.count)
            for try await (index,bytes) in group { results[index] = bytes }
            return results
        }
        var result = try parse(payload)
        result.release = release
        guard result.items.count == manifest["products"] as? Int else { throw URLError(.badServerResponse) }
        let pointer = cache.appending(path:"active")
        let previous = try? String(contentsOf:pointer,encoding:.utf8)
        let slot = previous == "a" ? "b" : "a"
        let directory = cache.appending(path:slot,directoryHint:.isDirectory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for (key,data) in zip(files,payload) {
            try data.write(to: directory.appending(path: key + ".json"), options: .atomic)
        }
        try Data(release.utf8).write(to:directory.appending(path:"release"),options:.atomic)
        try Data(slot.utf8).write(to:pointer,options:.atomic)
        return result
    }

    static func object(_ data: Data) throws -> Object {
        guard let object = try JSONSerialization.jsonObject(with: data) as? Object else { throw CocoaError(.fileReadCorruptFile) }
        return object
    }

    static func parse(_ files: [Data]) throws -> Catalog {
        var catalog = Catalog()
        let board = try object(files[4])
        let english = try object(files[0])
        guard let timestamp = english["updatedAt"] as? NSNumber else { throw CocoaError(.fileReadCorruptFile) }
        catalog.timestamp = Date(timeIntervalSince1970: timestamp.doubleValue / 1000)
        let japanese = try object(files[1])
        let japaneseSets = japanese["sets"] as? [String:[Any]] ?? [:]
        for (type,data) in [(Channel.en,english),(.ja,japanese),(.sealed,try object(files[2]))] {
            let isBox = type == .sealed
            guard let sets = (isBox ? english : data)["sets"] as? [String:[Any]],
                  let rows = data[isBox ? "items" : "cards"] as? [[Any]], !rows.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
            for row in rows {
                guard row.count >= 7, let id = row[0] as? Int, let name = row[1] as? String, let sid = row[isBox ? 3 : 2] as? String else { continue }
                let meta = sets[sid] ?? japaneseSets[sid] ?? []
                let group = meta.first as? String ?? "Other"
                let code = meta.dropFirst().first as? String ?? ""
                let number = isBox ? "" : [row[3],row[4]].compactMap { $0 as? String }.filter { !$0.isEmpty }.joined(separator: "/")
                let rarity = row[isBox ? 2 : 5] as? String ?? ""
                var prints: [PrintRun] = []
                if isBox { prints.append(PrintRun(id:"sealed",market:pennies(row[4]))) }
                else {
                    for values in row[6] as? [[Any]] ?? [] {
                        guard values.count >= 2,let key = values[0] as? String else { continue }
                        let conditions = values.count > 5 ? values[5] as? Object : nil
                        let movement = values.count > 4 ? (values[4] as? NSNumber)?.doubleValue : nil
                        prints.append(PrintRun(id:key, market:pennies(values[1]), changes:movement,
                                               conditions:conditions?.compactMapValues { pennies($0) } ?? [:]))
                    }
                }
                if prints.isEmpty { prints = [PrintRun(id:"unpriced")] }
                let key = [name,number,code,group,rarity,String(id)].joined(separator:" ").lowercased().replacingOccurrences(of:"é",with:"e")
                catalog.items[id] = Item(id:id,name:name,setID:sid,set:group,code:code,number:number,rarity:rarity,type:type,variants:prints,key:key)
                if type == .sealed && name.lowercased().hasPrefix("code card"){continue}
                catalog.order.append(id)
                if type == .en, let stem = number.split(separator:"/").first {
                    catalog.numbers[stem.lowercased(),default:[]].append(id)
                }
                catalog.sets[sid,default:[]].append(id)
            }
        }
        catalog.featured = board["spotlight"] as? [Int] ?? []
        catalog.movers = board["movers"] as? [Int] ?? []
        for channel in Channel.allCases { catalog.picks[channel] = board[channel.id] as? [Int] ?? [] }
        let defaults = board["sets"] as? [Int] ?? []
        let preferred = Set(defaults.compactMap { catalog.items[$0]?.setID })
        let others = catalog.sets.filter { !preferred.contains($0.key) }.values.compactMap { ids in
            ids.compactMap { catalog.items[$0] }.filter { $0.type != .sealed }.max { ($0.price ?? 0) < ($1.price ?? 0) }
        }.sorted { $0.set < $1.set }
        catalog.covers = defaults + others.map { $0.id }
        let formatter = dayFormatter()
        for (key,value) in board["history"] as? Object ?? [:] {
            guard let id = Int(key),let series = value as? Object else { continue }
            catalog.series[id] = series.mapValues { samples($0, formatter:formatter) }
        }
        for row in try object(files[3])["items"] as? [Object] ?? [] {
            guard let card = row["card"] as? Object, let key = card["id"] as? String,let id = Int(key.dropFirst(4)),
                  let v = row["variant"] as? String, let price = pennies(row["price"]), let discount = row["discount"] as? Double,
                  row["kind"] as? String == "ask" else { continue }
            catalog.deals.append(Bargain(item:id,variant:v,ask:price,discount:discount))
        }
        guard catalog.items.count > 1000 else { throw CocoaError(.fileReadCorruptFile) }
        return catalog
    }

    static func dayFormatter() -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier:"en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT:0)
        f.dateFormat = "yyyy-MM-dd"
        return f
    }
    static func samples(_ raw: Any?, formatter: DateFormatter) -> [Sample] {
        (raw as? [[Any]] ?? []).compactMap { pair in
            guard pair.count >= 2, let day = pair[0] as? String,let date = formatter.date(from:day),let value = pennies(pair[1]) else { return nil }
            return Sample(date:date,cents:value)
        }
    }
    static func history(_ item: Item, variant: String, release:String = "") async throws -> [Sample] {
        let data = try await download(host + "history/" + String(item.id % 256) + ".json" + (release.isEmpty ? "" : "?release=" + release))
        let history = try object(data)[String(item.id)] as? Object
        return samples(history?[variant], formatter:dayFormatter())
    }
    static func compare(_ item: Item) async throws -> [OfferPrice] {
        let source = "https://openapi.tcgtracking.com/v1/\(item.type == .ja ? 85 : 3)/sets/\(item.setID)/pricing"
        let response = try await download(source)
        let prices = try object(response)["prices"] as? Object
        let product = prices?[String(item.id)] as? Object
        let pricing = product?["tcg"] as? [String:Object] ?? [:]
        return pricing.map { OfferPrice(id:$0.key, market:pennies($0.value["market"]), low:pennies($0.value["low"])) }.sorted { $0.id < $1.id }
    }
}
