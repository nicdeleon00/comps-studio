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
        .sheet(isPresented:$zoom) { ZoomSheet(item:item) }
        .onAppear {
            if let v = store.book.watch[String(item.id)], v > 0 { target = dollars(v) }
        }
        .task(id:key) {
            waiting = true; offline = false
            history = store.catalog.series[item.id]?[key] ?? []
            do {
                let samples = try await Catalog.history(item,variant:key)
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
    let item: Item
    @State private var scale = 1.0
    var body: some View {
        NavigationStack {
            ScrollView([.horizontal,.vertical]) {
                Art(item:item).frame(width:310 * scale)
            }.frame(maxWidth:.infinity,maxHeight:.infinity)
            .toolbar {
                ToolbarItem(placement:.topBarLeading) { Button(scale == 1 ? "2×" : "1×") { scale = scale == 1 ? 2 : 1 } }
                ToolbarItem(placement:.topBarTrailing) { Button("Done") { dismiss() } }
            }
        }
    }
}
