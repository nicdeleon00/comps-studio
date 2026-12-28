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
                Text("Prices before Dec 18, 2026 use an earlier feed.").font(.caption2).foregroundStyle(.secondary)
            } else {
                Text("No history available for this period.").foregroundStyle(.secondary)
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
                if store.book.watch[String(item.id)] != nil { targetEditor }
                if waiting && history.isEmpty { ProgressView("Loading prices") }
                else { HistoryChart(data:history).id(key) }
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
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    let item: Item
    let printing: String
    @State private var tilt = CGSize.zero
    @State private var still = false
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
                Button(still || reduced ? "Still" : "Tilt",systemImage:"sun.max") { still.toggle(); tilt = .zero }
                    .disabled(reduced || scale > 1)
                Spacer()
                Text(scale > 1 ? "Drag to inspect" : "Pinch to zoom").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button(scale > 1 ? "1×" : "2×") { reset(scale > 1 ? 1 : 2) }
            }.buttonStyle(.bordered).padding(.horizontal)
        }.padding(.vertical).background(RadialGradient(colors:[Color(white:0.23),Color(red:0.045,green:0.073,blue:0.11)],center:.center,startRadius:10,endRadius:400).ignoresSafeArea())
            .preferredColorScheme(.dark).foregroundStyle(.white).sensoryFeedback(.selection,trigger:still)
    }
}
