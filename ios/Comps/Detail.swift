import SwiftUI
import Charts

struct HistoryChart: View {
    let data: [Sample]
    @State private var day: Date?
    @State private var period = 30
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var line: [Sample] { data.lastDays(period) }
    private var selected: Sample? {
        guard let day else { return line.last }
        return line.min { abs($0.date.timeIntervalSince(day)) < abs($1.date.timeIntervalSince(day)) }
    }
    var body: some View {
        let color = (line.change ?? 0) >= 0 ? Color.gain : Color.loss
        VStack(alignment:.leading,spacing:14) {
            HStack {
                Text("Price history").font(.headline)
                Spacer()
                Delta(fraction:line.change)
            }
            Picker("History range",selection:$period) {
                ForEach([7,30,90,0],id:\.self) { days in Text(days == 0 ? "All" : "\(days)D").tag(days) }
            }.pickerStyle(.segmented).onChange(of:period) { day = nil }
            if let selected, line.count > 1 {
                HStack {
                    Text(Catalog.dayFormatter().string(from:selected.date))
                    Spacer()
                    Text(usd(selected.cents)).monospacedDigit().bold()
                }.font(.subheadline)
                let baseline = Double(line.map { $0.cents }.min() ?? 0) / 100
                Chart {
                    ForEach(line) { point in
                        AreaMark(x:.value("Day",point.date),yStart:.value("Floor",baseline),yEnd:.value("USD",Double(point.cents)/100))
                            .foregroundStyle(LinearGradient(colors:[color.opacity(0.25),color.opacity(0)],startPoint:.top,endPoint:.bottom))
                        LineMark(x:.value("Day",point.date),y:.value("USD",Double(point.cents)/100))
                            .foregroundStyle(color).lineStyle(StrokeStyle(lineWidth:2.4,lineJoin:.round))
                    }
                    RuleMark(x:.value("Selected day",selected.date))
                        .foregroundStyle(.secondary).lineStyle(StrokeStyle(lineWidth:1,dash:[3,3]))
                    PointMark(x:.value("Day",selected.date),y:.value("Price",Double(selected.cents)/100))
                        .foregroundStyle(color)
                }
                .chartYScale(domain:.automatic(includesZero:false)).chartXSelection(value:$day)
                .chartXAxis { AxisMarks(values:.automatic(desiredCount:3)) }
                .frame(height:175)
                .sensoryFeedback(.selection,trigger:selected.date)
                .animation(reduced ? nil : .easeInOut(duration:0.18),value:period)
                HStack{
                    Text("Low "+usd(line.map{$0.cents}.min()))
                    Spacer()
                    Text("High "+usd(line.map{$0.cents}.max()))
                }.font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            } else {
                if let point=line.first {Text(Catalog.dayFormatter().string(from:point.date)+" · "+usd(point.cents)+" · First observation").font(.caption)}
                else {Text("No history available for this period.").foregroundStyle(.secondary)}
            }
        }
    }
}

struct DetailScreen: View {
    @EnvironmentObject private var store: Store
    let item: Item
    @State private var key: String
    @State private var history: [Sample] = []
    @State private var waiting = false
    @State private var offline = false
    @State private var offers: [OfferPrice] = []
    @State private var comparing = false
    @State private var issue = false
    @State private var lot: Lot?
    @State private var target = ""
    @State private var zoom = false
    @State private var targetSaved = false
    init(item: Item, variant: String? = nil) {
        self.item = item
        _key = State(initialValue:variant ?? item.variants[0].id)
    }

    var run: PrintRun { item.variants.first { $0.id == key } ?? item.variants[0] }
    var body: some View {
        ScrollView {
            VStack(alignment:.leading,spacing:20) {
                Button { zoom = true } label: {
                    Art(item:item).frame(height:315).shadow(color:.black.opacity(0.38),radius:17,y:10)
                        .frame(maxWidth:.infinity).padding(.vertical,24)
                        .background(RadialGradient(colors:[.ember.opacity(0.18),.clear],center:.center,startRadius:60,endRadius:250))
                }.buttonStyle(.plain).accessibilityLabel("Enlarge \(item.name)")
                VStack(alignment:.leading,spacing:7) {
                    Text(item.type.title.uppercased() + " · " + item.rarity.uppercased()).font(.caption2.bold()).tracking(1).foregroundStyle(Color.ember)
                    Text(item.name).font(.title.bold()).tracking(-0.8)
                    if let status=store.catalog.guide.printStatus(item.setID){Text(status).font(.caption).foregroundStyle(.secondary)}
                    NavigationLink { SetDetail(cover:item) } label: {
                        HStack { Text(item.caption); Image(systemName:"chevron.right").font(.caption) }
                    }.font(.subheadline).foregroundStyle(.secondary)
                }
                HStack {
                    Text(usd(run.market)).font(.largeTitle.bold()).monospacedDigit().contentTransition(.numericText())
                    Spacer()
                    if item.variants.count > 1 {
                        Picker("Printing",selection:$key) {
                            ForEach(item.variants) { Text($0.label).tag($0.id) }
                        }
                    }
                }
                if item.type != .sealed {
                    NavigationLink { GradePlan(item:item,raw:run.market) } label:{Label("Is it worth grading?",systemImage:"seal")}
                } else {
                    NavigationLink { SetPlan(setID:item.setID) } label:{Label("Compare pack value",systemImage:"chart.bar")}
                }
                if store.book.watch[String(item.id)] != nil { targetEditor }
                if waiting && history.isEmpty { ProgressView("Loading prices") }
                else if item.type == .sealed {HistoryChart(data:history).id(key)}
                else {PriceComparison(raw:history,price:run.market,grade:store.grade(item.id),item:item).id(key)}
                if offline { Text("Offline. Showing saved data when available.").font(.caption).foregroundStyle(.secondary) }
                if !run.conditions.isEmpty {
                    Divider()
                    Text("Condition prices").font(.headline)
                    ForEach(["LP","MP","HP","DMG"],id:\.self) { code in
                        if let cents = run.conditions[code] { LabeledContent(code,value:usd(cents)) }
                    }
                }
                ForEach(store.book.lots.filter { $0.product == item.id }) { entry in
                    Button { lot = entry } label: { Label(entry.info,systemImage:"rectangle.stack") }
                }
                Divider()
                Button { compare() } label: { Label("Compare Open TCG prices",systemImage:"arrow.triangle.2.circlepath") }.disabled(comparing)
                if comparing { ProgressView() }
                if issue { Text("Comparison unavailable. Try again later.").font(.caption) }
                ForEach(offers) { o in
                    LabeledContent(o.id,value:"\(usd(o.market)) · Low \(usd(o.low))").font(.subheadline)
                }
                if let url = URL(string:"https://www.tcgplayer.com/product/\(item.id)") {
                    Link("Check listings on TCGplayer",destination:url)
                }
            }.padding(.horizontal,20).padding(.bottom,18)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let url = URL(string:"https://www.tcgplayer.com/product/\(item.id)") {
                ShareLink(item:url)
            }
        }
        .safeAreaInset(edge:.bottom) {
            HStack {
                Button { lot = Lot(item,variant:key) } label: {
                    Label("Add to collection",systemImage:"plus").font(.headline)
                        .foregroundStyle(.black).frame(maxWidth:.infinity,minHeight:50)
                        .background(Color.ember,in:RoundedRectangle(cornerRadius:15))
                }
                StarButton(item:item)
            }.padding(.horizontal).padding(.vertical,10).background(.bar)
        }
        .sheet(item:$lot) { LotEditor(original:$0).presentationDetents([.medium,.large]) }
        .sheet(isPresented:$zoom) { ZoomSheet(item:item,printing:key) }
        .onAppear {
            if let v = store.book.watch[String(item.id)], v > 0 { target = dollars(v) }
        }
        .task(id:key + store.catalog.release) {
            waiting = true; offline = false
            history = store.catalog.series[item.id]?[key] ?? []
            do {
                let samples = try await Catalog.history(item,variant:key,release:store.catalog.release)
                if !Task.isCancelled && !samples.isEmpty { history = samples }
            } catch { if !Task.isCancelled { offline = true } }
            if !Task.isCancelled { waiting = false }
        }
    }

    var targetEditor: some View {
        HStack {
            TextField("Target price ($)",text:$target).keyboardType(.decimalPad).textFieldStyle(.roundedBorder)
                .onChange(of:target) { targetSaved = false }
            Button(targetSaved ? "Saved" : "Set target") {
                targetSaved = store.change { $0.watch[String(item.id)] = amount(target) ?? 0 }
            }.disabled(!target.isEmpty && amount(target) == nil)
        }
    }
    func compare() {
        Task {
            comparing = true; issue = false
            defer { comparing = false }
            do { offers = try await Catalog.compare(item); issue = offers.isEmpty }
            catch { issue = true }
        }
    }
}

struct ZoomSheet: View {
    @EnvironmentObject private var store:Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    let item: Item
    let printing: String
    @State private var tilt = CGSize.zero
    private var still:Bool {reduced}
    @State private var scale: CGFloat = 1
    @State private var storedScale: CGFloat = 1
    @State private var pan = CGSize.zero
    @State private var origin = CGSize.zero
    private var foil: Bool {
        let name = printing.lowercased()
        return item.type != .sealed && !name.contains("nonholo") && (name.contains("foil") || name.contains("holo"))
    }
    private var light: UnitPoint { UnitPoint(x:0.5+tilt.width*0.45,y:0.5+tilt.height*0.45) }
    private func clamp(_ value: CGFloat, _ limit: CGFloat) -> CGFloat {
        min(limit,max(-limit,value))
    }
    private func reset(_ next: CGFloat) {
        scale = next; storedScale = next; pan = .zero; origin = .zero; tilt = .zero
    }
    private func inspect(_ size: CGSize) -> some Gesture {
        DragGesture(minimumDistance:2).onChanged { value in
            if scale > 1 {
                pan = CGSize(width:clamp(origin.width + value.translation.width,size.width*(scale-1)/2),
                             height:clamp(origin.height + value.translation.height,size.height*(scale-1)/2))
            } else if !still && !reduced {
                tilt = CGSize(width:clamp(value.location.x/size.width*2-1,1),
                              height:clamp(value.location.y/size.height*2-1,1))
            }
        }.onEnded { _ in
            origin = pan
            withAnimation(reduced ? nil : .spring(duration:0.42,bounce:0.22)) { tilt = .zero }
        }
    }
    private func card(_ size: CGSize) -> some View {
        Art(item:item).frame(width:size.width,height:size.height)
            .overlay {
                ZStack {
                    if foil {
                        LinearGradient(colors:[.cyan,.pink,.yellow,.mint,.purple,.cyan],
                            startPoint:.topLeading,endPoint:.bottomTrailing)
                            .mask(LinearGradient(colors:[.clear,.white,.clear],startPoint:.leading,endPoint:.trailing)
                                .offset(x:tilt.width*size.width*0.6))
                            .opacity(0.38)
                    }
                    RadialGradient(colors:[.white.opacity(foil ? 0.52 : 0.24),.clear],
                        center:light,startRadius:0,endRadius:size.width*0.6)
                }.blendMode(.screen).opacity(min(1,Double(abs(tilt.width)+abs(tilt.height))*4))
            }
            .clipShape(RoundedRectangle(cornerRadius:size.width*0.05))
            .shadow(color:.black.opacity(0.65),radius:20,x:-10*tilt.width,y:16)
            .rotation3DEffect(.degrees(Double(-tilt.height)*13),axis:(x:1,y:0,z:0))
            .rotation3DEffect(.degrees(Double(tilt.width)*16),axis:(x:0,y:1,z:0))
            .scaleEffect(scale).offset(pan)
            .contentShape(Rectangle()).gesture(inspect(size))
            .simultaneousGesture(MagnifyGesture().onChanged { gesture in
                tilt = .zero
                scale = max(1,min(3,storedScale*gesture.magnification))
                pan = .zero; origin = .zero
            }.onEnded { _ in storedScale = scale })
            .onTapGesture(count:2) { reset(scale > 1 ? 1 : 2) }
    }
    var body: some View {
        VStack(spacing:14) {
            HStack {
                VStack(alignment:.leading) {
                    Text(item.short).font(.system(.title2,design:.serif,weight:.bold)).lineLimit(2)
                    Text(item.caption).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button { dismiss() } label: { Image(systemName:"xmark.circle.fill").font(.title) }
                    .accessibilityLabel("Close viewer")
            }.padding(.horizontal)
            GeometryReader { box in
                let width = min(box.size.width*0.88,box.size.height*0.65)
                card(CGSize(width:width,height:width*1.4))
                    .position(x:box.size.width/2,y:box.size.height/2)
            }.clipped()
            HStack {
                Spacer()
                Text(scale > 1 ? "Drag to inspect" : "Pinch to zoom").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button(scale > 1 ? "1×" : "2×") { reset(scale > 1 ? 1 : 2) }
            }.buttonStyle(.bordered).padding(.horizontal)
        }.padding(.vertical).background(RadialGradient(colors:[Color(white:0.23),Color(red:0.045,green:0.073,blue:0.11)],center:.center,startRadius:10,endRadius:400).ignoresSafeArea())
            .preferredColorScheme(.dark).foregroundStyle(.white).sensoryFeedback(.selection,trigger:still)
    }
}


struct GuideData:Decodable {
    struct Observation:Decodable {
        let day:String
        let nine,ten:Double
        init(from decoder:Decoder)throws {
            var a=try decoder.unkeyedContainer()
            day=try a.decode(String.self)
            nine=try a.decode(Double.self)
            ten=try a.decode(Double.self)
        }
    }
    struct Grade:Decodable {
        let history:[Observation]?
        let nine,ten:Double
        let gems,total:Int
        let date,url:String
        let provider,popDate,nineDate,tenDate:String?
        var rate:String { String(format:"%.1f%%",100*Double(gems)/Double(total)) }
    }
    struct Reference:Decodable {
        let id,date,popDate:String
        let count:Int
        let ten:Double
        var source:URL {URL(string:"https://price.cardz.game/api/v1/cards/"+id)!}
        struct Daily:Decodable {
            struct Point:Decodable {let at:String;let priceUsd:Double?;let priceStatus:String?}
            let id:String
            let historyDaily:[Point]
        }
        func history() async throws -> [Sample] {
            guard id.range(of:"^c[a-z0-9]{8,40}$",options:.regularExpression) != nil else {return []}
            let data=try await Catalog.download(source.absoluteString)
            let response=try JSONDecoder().decode(Daily.self,from:data)
            guard response.id==id else{return []}
            let formatter=Catalog.dayFormatter()
            var days=[Date:Int]()
            for p in response.historyDaily where p.priceStatus=="ready" {
                if let d=formatter.date(from:String(p.at.prefix(10))),let v=p.priceUsd,v>0,v<10000000 {
                    days[d]=Int((100*v).rounded())
                }
            }
            return days.map{Sample(date:$0.key,cents:$0.value)}.sorted{$0.date<$1.date}
        }
    }
    struct Benchmark:Decodable {
        let date:String
        let tracked,total,gems:Int
        var rate:String {String(format:"%.1f%%",Double(gems)*100/Double(total))}
    }
    var references:[String:Reference]?=nil
    var setRates:[String:Benchmark]?=nil
    struct Sync:Decodable {let day:String;let accepted:Int}
    var sync:Sync?=nil
    var outOfPrint:[String]?=nil
    var historical:[String]?=nil
    func printStatus(_ id:String)->String? {
        if outOfPrint?.contains(id)==true {return "Out of print"}
        if historical?.contains(id)==true {return "Historical MSRP · print status unconfirmed"}
        return nil
    }
    struct Format:Decodable {let packs,retail:Int}
    var slots:[String:[String:Double]]?=nil
    var extraPacks:[String:Format]?=nil
    var partial:[String]?=nil
    let grades:[String:Grade]
    let rates:[String:[Int]]
    let packs:[String:Format]
    static let shared:GuideData = {
        guard let data=try? Catalog.bundled("guide"),let guide=try? JSONDecoder().decode(Self.self,from:data) else {
            return GuideData(grades:[:],rates:[:],packs:[:])
        }
        return guide
    }()
}
private struct PackMath {
    struct Option:Identifiable {
        let item:Item
        let price,n:Int
        let ev,savings,unique:Double
        var id:Int{item.id}
        var ratio:Double {ev/Double(price)}
    }
    let remaining:[Item]
    let singles:Int
    let options:[Option]
    let excluded:Int
    let plan:String
    let budget:Int
    init(_ catalog:Catalog,_ book:Book,_ sid:String,_ retail:Bool,_ custom:Int?=nil,_ count:Int=1) {
        let config=catalog.guide
        let all=catalog.sets[sid,default:[]].compactMap{catalog.items[$0]}
        let cards=all.filter{$0.type != .sealed}
        let owned=Set(book.lots.map{$0.product})
        let need=cards.filter{!owned.contains($0.id)}
        remaining=need
        let base=need.compactMap{$0.price}.reduce(0,+)
        singles=base
        let r=config.rates[sid] ?? []
        var slots:[String:Double]=[:]
        if r.count==5 {
            let categories=["Double Rare","Ultra Rare","Illustration Rare","Special Illustration Rare","Hyper Rare"]
            for (i,label) in categories.enumerated() where r[i]>0 {slots[label]=1/Double(r[i])}
            slots["Mega Hyper Rare"]=slots["Hyper Rare"]
            slots["Common"]=4;slots["Uncommon"]=3
            slots["Rare"]=1-(slots["Double Rare"] ?? 0)-(slots["Ultra Rare"] ?? 0)
        }
        if let supplied=config.slots?[sid]{slots=supplied}
        let eligible=cards.filter{!$0.name.contains(" Ball Pattern)") && $0.variants.first?.id != "reverseHolofoil"}
        let grouped=Dictionary(grouping:eligible){ item -> String in
            if item.rarity=="Ultra Rare" && (slots["Pokémon V"] != nil || slots["VMAX"] != nil) {
                if item.name.hasSuffix(" V"){return "Pokémon V"}
                if item.name.hasSuffix(" VMAX"){return "VMAX"}
                if item.name.hasSuffix("(Full Art)"){return "Full art"}
            }
            return item.rarity
        }
        var value=0.0
        var unknown=cards.count-eligible.count
        var rows:[(Double,Double,Int)]=[]
        for (rarity,group) in grouped {
            guard let weight=slots[rarity] else {unknown+=group.count;continue}
            let chance=min(1.0,weight/Double(group.count))
            let missing=group.filter{!owned.contains($0.id)}
            let subtotal=missing.compactMap{$0.price}.reduce(0,+)
            rows.append((chance,Double(subtotal),missing.count))
            value+=Double(group.compactMap{$0.price}.reduce(0,+))*chance
        }
        excluded=unknown
        func expected(_ n:Int)->(Double,Double) {
            var saved=0.0,newCards=0.0
            for (chance,total,count) in rows {
                let hit=1-pow(1-chance,Double(n))
                saved+=hit*total;newCards+=hit*Double(count)
            }
            return (saved,newCards)
        }
        var list:[Option]=[]
        for item in all where item.type == .sealed {
            guard !item.name.lowercased().contains("code card"),let f=config.packs[String(item.id)] ?? config.extraPacks?[String(item.id)],(1...144).contains(f.packs) else{continue}
            let cost=retail && config.printStatus(sid)==nil ? f.retail : (item.price ?? 0)
            guard cost>0 else{continue}
            let result=expected(f.packs)
            list.append(Option(item:item,price:cost,n:f.packs,ev:value*Double(f.packs),savings:result.0,unique:result.1))
        }
        if let price=custom,price>0,!slots.isEmpty,let cover=cards.first {
            let result=expected(count)
            list.append(Option(item:cover,price:price,n:count,ev:value*Double(count),savings:result.0,unique:result.1))
        }
        options=list.sorted{$0.ratio>$1.ratio}
        var best=base,description="Buy singles"
        var cost=Array(repeating:Int.max,count:145)
        var last=[Int:Int]()
        cost[0]=0
        for n in 1...144 {
            for (i,o) in list.enumerated() where o.n<=n && cost[n-o.n] != Int.max {
                let candidate=cost[n-o.n]+o.price
                if candidate<cost[n]{cost[n]=candidate;last[n]=i}
            }
            if cost[n]==Int.max {continue}
            let rest=base-Int(expected(n).0.rounded())
            guard cost[n]+rest<best else{continue}
            best=cost[n]+rest
            var k=n,counts=[Int:Int]()
            while let i=last[k]{counts[i,default:0]+=1;k-=list[i].n}
            let order=counts.keys.sorted{list[$0].price*list[$1].n<list[$1].price*list[$0].n}
            var steps=[String]()
            for i in order{
                let option=list[i],qty=counts[i] ?? 0
                let name=option.item.type == .sealed ? option.item.name : "Your offer"
                steps.append("\(qty) × \(name) · "+usd(qty*option.price))
            }
            steps.append("Recheck pulls, then singles · ~"+usd(rest))
            description=steps.joined(separator:"\n")
        }
        budget=best;plan=need.isEmpty ? "Set complete" : description
    }
}
#if DEBUG
func verifyPlanner(_ catalog:Catalog,book:Book) {
    precondition((GuideData.shared.slots?.count ?? 0)>=124)
    precondition((GuideData.shared.grades["517045"]?.history?.count ?? 0)>20)
    let friend=PublicCard(id:"a",product:517045,variant:"holofoil",binder:"Test",condition:"NM",grade:"")
    let another=PublicCard(id:"b",product:502548,variant:"normal",binder:"Test",condition:"NM",grade:"")
    let swap=Proposal(id:"test",code:"QA",outgoing:true,stage:"accepted",confirmed:false,giving:[friend,another],receiving:[another],give:friend,take:another)
    let bytes=try! JSONEncoder().encode(swap)
    let decoded=try! JSONDecoder().decode(Proposal.self,from:bytes)
    precondition(decoded.giving?.count==2 && decoded.receiving?.count==1)
    if let item=catalog.items[517045]{
        var first=Lot(item)
        let second=first
        first.grade="PSA 9";first.condition="Graded"
        precondition(first.identity != second.identity)
        let url=MassEntry.url([item])?.absoluteString ?? ""
        precondition(url.contains("c=1-517045") && url.contains("productline=Pokemon"))
    }else{preconditionFailure("Missing control card")}
    let mark=PortfolioMark(day:"2026-12-30",raw:100,graded:200,sealed:400)
    precondition(mark.value(0)==700 && mark.value(2)==200)
    precondition(PackMath(catalog,book,"24326",false).options.allSatisfy{!$0.item.name.hasPrefix("Code Card")})
    precondition(!PackMath(catalog,book,"2848",false).options.isEmpty)
    let jp=PackMath(catalog,book,"23599",false)
    precondition(jp.options.contains{$0.n==20 && $0.item.code=="SV2a"})
    precondition(PackMath(catalog,book,"23608",false).options.contains{$0.n==30})
    let guide=GuideData.shared
    precondition((guide.references?.count ?? 0)>2000 && (guide.setRates?.count ?? 0)>100)
    precondition(guide.references?["517045"]?.id=="c40cf02c7783852e4")
    precondition((guide.setRates?["23237"]?.total ?? 0) > 0)
    let result=PackMath(catalog,book,"23237",false)
    precondition(result.options.contains{$0.n==16} && result.options.contains{$0.n==9})
    precondition(catalog.guide.grades.count>=167 && catalog.guide.printStatus("604")=="Out of print")
    precondition(PackMath(catalog,book,"23237",true).budget==result.budget)
    let special=PackMath(catalog,book,"24325",false)
    precondition(special.excluded>100 && special.options.count>0)
    precondition(result.budget<=result.singles && GuideData.shared.grades["517045"] != nil)
}
#endif
struct BuyingGuide:View {
    @EnvironmentObject private var store:Store
    @State private var retail=false
    @State private var rank=0
    @State private var grade=false
    @State private var query=""
    private var bestOffers:[PackMath.Option] {
        let catalog=store.catalog
        let ids=catalog.guide.slots?.keys.map{$0} ?? Array(catalog.guide.rates.keys)
        return ids.filter{!retail || catalog.guide.printStatus($0)==nil}
            .compactMap{PackMath(catalog,store.book,$0,retail).options.first}
            .sorted{ a,b in
                if rank==1 {return a.ev/Double(a.n)>b.ev/Double(b.n)}
                if rank==2 {return a.price*b.n<b.price*a.n}
                return a.ratio>b.ratio
            }
    }
    private var gradeKeys:Set<String>{
        Set(store.catalog.guide.grades.keys).union(store.catalog.guide.references?.keys.map{$0} ?? []).union(store.checkedGrades.keys)
    }
    private var gradedItems:[Item] {
        let data=gradeKeys
        let tokens=simplified(query).split(separator:" ").map(String.init)
        let owned=Set(store.book.lots.map{$0.product})
        let options:[Item]=tokens.isEmpty ? data.compactMap{store.catalog.items[Int($0) ?? 0]} : Array(store.catalog.items.values)
        return options.filter{ item in
            guard item.type != .sealed else{return false}
            return tokens.allSatisfy{item.key.contains($0)}
        }.sorted{a,b in
            if owned.contains(a.id) != owned.contains(b.id) {return owned.contains(a.id)}
            let aFull=store.grade(a.id) != nil,bFull=store.grade(b.id) != nil
            if aFull != bFull {return aFull}
            return (a.price ?? 0)>(b.price ?? 0)
        }
    }
    var body:some View {
        List {
            NavigationLink {SetsScreen(planning:true)} label:{Label("Finish a set",systemImage:"square.grid.3x3")}
            Picker("Analysis",selection:$grade){
                Text("Open packs").tag(false);Text("Grade cards").tag(true)
            }.pickerStyle(.segmented)
            if grade {
                Section {
                    Link("Prices by PokeInvest",destination:URL(string:"https://www.pokeinvest.io")!)
                    if let sync=store.catalog.guide.sync {
                        Text("Daily rotation · \(sync.accepted) updated on \(sync.day). Check each card’s date.").font(.caption)
                    }
                    Link("CARDZ Market Cap · matched PSA 10 references",destination:URL(string:"https://price.cardz.game/data")!)
                    Link("CC BY 4.0",destination:URL(string:"https://creativecommons.org/licenses/by/4.0/")!)
                    Text("Paired PSA prices · "+String(store.catalog.guide.grades.count)+". Search all cards for live checks.").font(.caption)
                    TextField("Filter by name, number or set",text:$query)
                }
                Section("PSA prices · \(gradeKeys.count) cards") {
                    ForEach(gradedItems){ item in
                        if let row=store.grade(item.id) {
                            NavigationLink { GradePlan(item:item,raw:item.price) } label:{
                                HStack {Art(item:item).frame(width:46,height:64)
                                    VStack(alignment:.leading,spacing:3){
                                        Text(item.name).bold()
                                        Text(item.caption).font(.caption)
                                        Text(usd(item.price)+" raw · "+row.rate+" gems").font(.caption)
                                        Text("9  "+usd(Int((row.nine*100).rounded()))+"    10  "+usd(Int((row.ten*100).rounded()))).font(.caption.bold())
                                        Text((row.provider ?? "Last Sold")+" · "+row.date).font(.caption2).foregroundStyle(.secondary)
                                    }
                                }
                            }
                        } else {
                            NavigationLink { GradePlan(item:item,raw:item.price) } label:{
                                ReferenceRow(item:item,ref:store.catalog.guide.references?[String(item.id)])
                            }
                        }
                    }
                }
                Text("Open any card to enter your own graded sales.").font(.footnote)
            } else {
                Toggle("Use reference MSRP",isOn:$retail)
                Picker("Sort by",selection:$rank){
                    Text("Return").tag(0);Text("Pack value").tag(1);Text("Pack cost").tag(2)
                }.pickerStyle(.segmented)
                let picks=bestOffers
                Section(rank==1 ? "Highest pull value per pack" : rank==2 ? "Lowest cost per pack" : "Best modeled return per set") {
                    ForEach(picks) { pick in
                        NavigationLink { SetPlan(setID:pick.item.setID,retail:retail) } label:{
                            HStack {Art(item:pick.item).frame(width:48,height:60)
                                VStack(alignment:.leading,spacing:4) {
                                    Text(pick.item.set).bold()
                                    Text(pick.item.name).font(.caption)
                                    Text(usd(Int((Double(pick.price)/Double(pick.n)).rounded()))+" per pack · "+usd(Int((pick.ev/Double(pick.n)).rounded()))+" pull value").font(.caption.bold())
                                    if store.catalog.guide.partial?.contains(pick.item.setID)==true{Text("Partial odds").font(.caption2).foregroundStyle(.secondary)}
                                    if let status=store.catalog.guide.printStatus(pick.item.setID){Text(status).font(.caption2).foregroundStyle(.secondary)}
                                    Text(usd(Int(pick.ev.rounded()))+" expected · "+usd(pick.price)+" cost").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(pick.ratio,format:.percent.precision(.fractionLength(0))).bold().monospacedDigit()
                            }
                        }
                    }
                }
                Text("Estimated gross card value divided by price. No guarantee of profit. Tap a set to see assumptions and your completion plan.").font(.footnote)
            }
        }.navigationTitle("Collector lab")
    }
}
struct SetPlan:View {
    let setID:String
    @State var retail=false
    @State private var custom=""
    @State private var customCount=1
    @EnvironmentObject private var store:Store
    var body:some View {
        let guide=store.catalog.guide
        let hasRetail=store.catalog.sets[setID,default:[]].contains{(guide.packs[String($0)]?.retail ?? 0)>0}
        let model=PackMath(store.catalog,store.book,setID,retail && hasRetail,amount(custom),customCount)
        List {
            Section("Your collection · \(model.remaining.count) missing"){
                if let card=model.remaining.max(by:{($0.price ?? 0)<($1.price ?? 0)}){
                    NavigationLink {DetailScreen(item:card)} label:{ItemRow(item:card,note:"Highest priced missing card",value:usd(card.price))}
                }
                Text(model.plan).font(.headline).lineSpacing(5)
                if guide.partial?.contains(setID)==true{Text("Partial pull data. Unmodeled hits receive no credit.").font(.caption)}
                LabeledContent("Estimated total",value:usd(model.budget))
                LabeledContent("Singles only",value:usd(model.singles))
                let unpriced=model.remaining.filter{$0.price==nil}.count
                if unpriced>0 {Text("\(unpriced) missing cards excluded from totals without prices.").font(.caption)}
            }
            Section("Compare buying options"){
                if let status=guide.printStatus(setID) {
                    Text(status).bold()
                    Text("Estimates use resale prices.").font(.footnote)
                    if hasRetail { DisclosureGroup("Historical prices"){
                        ForEach(model.options){o in
                            if let f=guide.packs[String(o.id)],f.retail>0 {
                                LabeledContent(o.item.name,value:usd(f.retail))
                            }
                        }
                    }
                    }
                } else if hasRetail {Toggle("Use reference MSRP",isOn:$retail)}
                if guide.slots?[setID] != nil {
                TextField("Your offer ($)",text:$custom).keyboardType(.decimalPad)
                Stepper("Packs in offer · "+String(customCount),value:$customCount,in:1...144)
                }
                ForEach(model.options){ o in
                    VStack(alignment:.leading,spacing:5){
                        Text(o.item.type == .sealed ? o.item.name : "Your offer").bold()
                        Text("\(o.n) packs · \(usd(o.price)) cost · \(usd(Int(o.ev.rounded()))) expected")
                        Text(String(format:"%.1f new cards on average",o.unique)+" · "+usd(Int(o.savings.rounded()))+" in singles avoided").foregroundStyle(.secondary)
                    }.font(.subheadline)
                }
                if model.options.isEmpty {Text(guide.slots?[setID] == nil ? "Singles list only. No verified slot data for this set." : "Enter your pack or box price for a comparison.")}
            }
            if let weights=guide.slots?[setID] { Section("Model notes"){
                ForEach(weights.keys.sorted(),id:\.self){tier in
                    let weight=weights[tier] ?? 0
                    if weight>0 { LabeledContent(tier,value:weight>=1 ? "\(Int(weight)) slots" : String(format:"1 in %.1f",1/weight)) }
                }
                if weights["Holo Rare"] != nil {Link("Wizards foil estimates",destination:URL(string:"https://www.elitefourum.com/t/wotc-chat-logs-from-feb-2000-to-nov-2000-q-a-w-employees/16872/1")!)}
                if setID=="23599" {Link("Japanese 151 estimates",destination:URL(string:"https://www.kaikancards.com/en/pages/japanse-versie/sv2a")!)}
                if weights["Art Rare"] == nil && setID != "23599" {
                Link("English estimates · Pullnomics",destination:URL(string:"https://pullnomics.com/guides/pokemon-tcg-pull-rates-by-set")!)
                Link("Pack structure · Bulbapedia",destination:URL(string:"https://bulbapedia.bulbagarden.net/wiki/Pull_ratio")!)
                }
                if weights["Art Rare"] != nil {Link("Japanese box estimates · Woopr",destination:URL(string:"https://wooprtcg.com.au/guides/japanese-pokemon-pull-rates-box-guarantees")!)}
                Text("Compares up to 144 packs across mixed formats plus missing singles. Assumes equal odds within each listed rarity and independent packs. Excludes reverse slots, bonuses, duplicate resale and fees. \(model.excluded) cards outside modeled rarities. MSRP is a reference, not availability.").font(.footnote)
                if weights["Art Rare"] == nil && setID != "23599" {Link("Pull rates · TCG Rate",destination:URL(string:"https://tcgrate.com/pokemon/pull-rates/")!)}
            }
            }
            Section("Missing singles"){
                if !model.remaining.isEmpty {MassEntry(items:model.remaining)}
                ForEach(model.remaining.sorted{($0.price ?? 0)>($1.price ?? 0)}){ item in
                    NavigationLink { DetailScreen(item:item) } label:{ItemRow(item:item,note:item.number,value:usd(item.price))}
                }
            }
        }.navigationTitle("Finish the set")
    }
}
struct GradePlan:View {
    @EnvironmentObject private var store:Store
    let item:Item
    let raw:Int?
    @State private var rawInput=""
    @State private var nine=""
    @State private var ten=""
    @State private var gem=""
    @State private var cost="30"
    @State private var fee="13"
    @State private var below="15"
    @State private var low=""
    private func field(_ title:String,_ bind:Binding<String>)->some View {
        HStack{Text(title);Spacer();TextField("Enter",text:bind).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width:95)}
    }
    var body:some View {
        let snap=store.grade(item.id)
        let ref=store.catalog.guide.references?[String(item.id)]
        Form {
            Section{
                HStack{Art(item:item).frame(width:68,height:96);VStack(alignment:.leading){Text(item.name).bold();Text(item.caption).font(.caption);Text(usd(raw)+" raw")}}
                if let snap {
                    GradeBars(raw:amount(rawInput),nine:amount(nine),ten:amount(ten),rate:Double(snap.gems)/Double(snap.total))
                    if snap.provider=="PokeInvest" {
                        Link("Prices by PokeInvest",destination:URL(string:"https://www.pokeinvest.io")!)
                        Text("Checked \(snap.date) · population \(snap.popDate ?? "undated")").font(.caption)
                        Text("Last sales · 9 on \(snap.nineDate ?? "—") · 10 on \(snap.tenDate ?? "—")").font(.caption)
                    }
                    if let url=URL(string:snap.url) {
                        Link((snap.provider ?? "Last Sold")+" · "+snap.date,destination:url)
                    }
                    Text("\(snap.gems) gems / \(snap.total) graded · \(snap.rate)").font(.footnote)
                }
                else {
                    if let ref {ReferenceCredit(ref:ref)}
                    BenchmarkNote(item:item)
                    GradeLookup(item:item){row in
                        nine=String(row.nine);ten=String(row.ten)
                        let rate=Double(row.gems)*100/Double(row.total)
                        gem=String(format:"%.2f",rate)
                        if rate>85 {below=String(format:"%.2f",(100-rate)/2)}
                    }
                }
            }
            Section("Your assumptions"){
                field("Raw ($)",$rawInput)
                field("PSA 9 ($)",$nine);field("PSA 10 ($)",$ten);field("Gem rate (%)",$gem)
                field("Below 9 chance (%)",$below);field("Below 9 sale ($)",$low)
                field("Grading + shipping ($)",$cost);field("Selling fee (%)",$fee)
            }
            Section("Compared with selling raw"){
                if let raw=amount(rawInput),raw>0,let a=amount(nine),a>0,let b=amount(ten),b>0,let c=amount(cost),let l=amount(low),
                   let g=amount(gem),let f=amount(fee),let d=amount(below),g+d<=10000,f<10000 {
                    let net=1-Double(f)/10000
                    let expected=(Double(a)*Double(10000-g-d)+Double(b)*Double(g)+Double(l)*Double(d))/10000
                    let gain=Int(((expected-Double(raw))*net).rounded())-c
                    Text(gain>0 ? "Grade · +"+usd(gain) : "Keep raw · "+usd(gain)).font(.title3.bold())
                    LabeledContent("PSA 9 difference",value:usd(Int(Double(a-raw)*net)-c))
                    LabeledContent("PSA 10 difference",value:usd(Int(Double(b-raw)*net)-c))
                    if b>a {
                        let needed=Double(raw-a)+Double(c)/net+Double(a-l)*Double(d)/10000
                        let rate=max(0.0,100*needed/Double(b-a))
                        LabeledContent("Break-even gem rate",value:rate>100-Double(d)/100 ? "Unreachable" : String(format:"%.1f%%",rate))
                    }
                    Text("Population rates reflect submitted copies. Grade risk, costs and fees are editable estimates. The remaining probability is PSA 9.").font(.footnote)
                } else {Text("Enter all prices and valid percentages. A raw quote is required.")}
            }
        }.navigationTitle("Grade or keep raw?")
        .onAppear{
            if rawInput.isEmpty {rawInput=dollars(raw)}
            if low.isEmpty {low=dollars(raw)}
            if snap==nil,let ref,ten.isEmpty {ten=String(ref.ten)}
            if let snap,ten.isEmpty {
                ten=String(snap.ten);nine=String(snap.nine)
                let rate=Double(snap.gems)*100/Double(snap.total)
                gem=String(format:"%.2f",rate)
                if rate>85 {below=String(format:"%.2f",(100-rate)/2)}
            }
        }
    }
}

struct MassEntry:View {
    let items:[Item]
    static func url(_ group:[Item])->URL? {
        let line=group.first?.type == .ja ? "Pokemon Japan" : "Pokemon"
        var parts=URLComponents(string:"https://www.tcgplayer.com/massentry")
        parts?.queryItems=[URLQueryItem(name:"c",value:group.map{"1-"+String($0.id)}.joined(separator:"||")),URLQueryItem(name:"productline",value:line)]
        return parts?.url
    }
    var body:some View{
        ForEach(Array(stride(from:0,to:items.count,by:120)),id:\.self){start in
            let end=min(items.count,start+120)
            if let url=Self.url(Array(items[start..<end])){
                Link("Buy missing singles · \(start+1)–\(end)",destination:url)
            }
        }
        Text("Review the prefilled TCGplayer list, condition and printing before adding to cart.").font(.caption).foregroundStyle(.secondary)
    }
}
struct GradeBars:View {
    let raw,nine,ten:Int?
    let rate:Double
    private func bar(_ name:String,_ value:Int?,_ color:Color)->some View {
        let peak=max(raw ?? 0,nine ?? 0,ten ?? 0,1)
        return HStack {
            Text(name).frame(width:50,alignment:.leading)
            ProgressView(value:Double(value ?? 0),total:Double(peak)).tint(color)
            Text(usd(value)).monospacedDigit()
        }.font(.caption.bold())
    }
    var body:some View{
        VStack(alignment:.leading,spacing:12){
            HStack {
                ZStack{
                    Circle().stroke(Color.secondary.opacity(0.18),lineWidth:6)
                    Circle().trim(from:0,to:CGFloat(rate)).stroke(Color.ember,style:StrokeStyle(lineWidth:6,lineCap:.round)).rotationEffect(.degrees(-90))
                }.frame(width:38,height:38)
                Text(rate,format:.percent.precision(.fractionLength(1))).font(.title2.bold())
                Text("PSA gem rate").foregroundStyle(.secondary)
            }
            bar("Raw",raw,.secondary)
            bar("PSA 9",nine,.ember)
            bar("PSA 10",ten,.gain)
        }.padding(.vertical,6)
    }
}
struct PriceComparison:View {
    let raw:[Sample]
    let price:Int?
    let grade:GuideData.Grade?
    let item:Item
    @EnvironmentObject private var store:Store
    @State private var mode=0
    @State private var daily:[Sample]=[]
    @State private var loading=false
    private var ref:GuideData.Reference? {store.catalog.guide.references?[String(item.id)]}
    private var line:[Sample]{
        if mode==11,let ref{
            if !daily.isEmpty{return daily}
            if let d=Catalog.dayFormatter().date(from:ref.date){return [Sample(date:d,cents:Int((ref.ten*100).rounded()))]}
            return []
        }
        guard mode != 0,let grade else{return raw}
        let f=Catalog.dayFormatter()
        let observations:[Sample]=(grade.history ?? []).compactMap{ row in
            guard let day=f.date(from:row.day) else{return nil}
            return Sample(date:day,cents:Int(((mode==9 ? row.nine : row.ten)*100).rounded()))
        }
        if observations.isEmpty,let day=f.date(from:grade.date){
            return [Sample(date:day,cents:Int(((mode==9 ? grade.nine : grade.ten)*100).rounded()))]
        }
        return observations
    }
    var body:some View{
        VStack(alignment:.leading,spacing:10){
            if grade != nil || ref != nil {
                Picker("Price series",selection:$mode){
                    Text("Raw").tag(0)
                    if grade != nil {Text("PSA 9").tag(9);Text("PSA 10").tag(10)}
                    if ref != nil {Text(grade==nil ? "PSA 10" : "10 daily").tag(11)}
                }.pickerStyle(.segmented)
            }
            if let ref,grade==nil || mode==11 {
                ReferenceCredit(ref:ref)
                if mode==11 {
                    if loading {ProgressView("Loading daily history")}
                    else if daily.isEmpty {Text("Only the dated reference is available.").font(.caption)}
                }
            } else if let grade {
                GradeBars(raw:price,nine:Int((grade.nine*100).rounded()),ten:Int((grade.ten*100).rounded()),rate:Double(grade.gems)/Double(grade.total))
                Link("Prices by PokeInvest · "+grade.date,destination:URL(string:"https://www.pokeinvest.io")!).font(.caption)
            }
            if grade==nil {BenchmarkNote(item:item);GradeLookup(item:item)}
            HistoryChart(data:line).id(mode)
        }.task(id:mode){
            guard mode==11,let ref,daily.isEmpty else{return}
            loading=true
            defer{loading=false}
            if let points=try? await ref.history(),!Task.isCancelled {daily=points}
        }
    }
}

struct ReferenceRow:View {
    let item:Item
    let ref:GuideData.Reference?
    var body:some View {
        HStack{
            Art(item:item).frame(width:46,height:64)
            VStack(alignment:.leading,spacing:3){
                Text(item.name).bold()
                Text(item.caption).font(.caption)
                if let ref{
                    Text("PSA 10 · "+usd(Int((ref.ten*100).rounded()))).font(.caption.bold())
                    Text("CARDZ Market Cap · "+ref.date).font(.caption2)
                }else{Text("Check grading data").font(.caption)}
            }
        }
    }
}
struct ReferenceCredit:View {
    let ref:GuideData.Reference
    var body:some View{
        VStack(alignment:.leading,spacing:4){
            Text("PSA 10 reference · "+usd(Int((ref.ten*100).rounded()))+" · "+ref.date).bold()
            Text(String(ref.count)+" PSA 10s · "+ref.popDate)
            Link("CARDZ Market Cap · matched by Comps",destination:ref.source)
            Link("CC BY 4.0",destination:URL(string:"https://creativecommons.org/licenses/by/4.0/")!)
        }.font(.caption)
    }
}
struct BenchmarkNote:View {
    let item:Item
    @EnvironmentObject private var store:Store
    var body:some View{
        if item.type == .en,let b=store.catalog.guide.setRates?[item.setID] {
            VStack(alignment:.leading,spacing:3){
                Text("Set benchmark · "+b.rate+" PSA 10").bold()
                Text("Across "+String(b.tracked)+" cards in this set. The individual gem rate is unknown.")
                Link("Pokémon Intel (pokemonintel.ai) · matched sets · "+b.date,destination:URL(string:"https://pokemonintel.ai/data/")!)
                Link("CC BY 4.0",destination:URL(string:"https://creativecommons.org/licenses/by/4.0/")!)
            }.font(.caption)
        }
    }
}
struct GradeLookup:View {
    let item:Item
    var apply:((GuideData.Grade)->Void)?=nil
    @EnvironmentObject private var store:Store
    @State private var busy=false
    @State private var message=""
    var body:some View{
        if let member=store.member{
            Button {
                busy=true;message=""
                Task {
                    defer {busy=false}
                    do{
                        let data=try await MemberAPI.post("/functions/v1/grade-check",body:["id":item.id],token:member.access_token)
                        let row=try JSONDecoder().decode(GuideData.Grade.self,from:data)
                        guard row.total>0,row.gems>=0,row.gems<=row.total,row.nine>0,row.ten>0 else{throw AccountError("Check unavailable.")}
                        store.checkedGrades[String(item.id)]=row
                        apply?(row)
                    }catch{message=error.localizedDescription}
                }
            } label:{Label(busy ? "Checking sales…" : "Check PSA 9, 10 & gem rate",systemImage:"magnifyingglass")}.disabled(busy)
            if !message.isEmpty{Text(message).font(.caption)}
        }else{Text("Sign in for a live PSA lookup, or enter your own estimates.").font(.caption)}
    }
}
