import SwiftUI
import Vision
import AVFoundation
import PhotosUI
import ImageIO
import CoreImage

// The capture session stays on its own queue. Frames never leave this device.
final class Lens: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label:"comps.camera")
    private let output = AVCapturePhotoOutput()
    private var device: AVCaptureDevice?
    @Published var ready = false
    @Published var issue: String?
    @Published var frame: Data?

    func start() async {
        guard await AVCaptureDevice.requestAccess(for:.video) else {
            await MainActor.run { self.issue = "Allow camera access in Settings or choose a photo." }
            return
        }
        guard !Task.isCancelled else { return }
        queue.async {
            if self.session.inputs.isEmpty {
                guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.back),
                      let input = try? AVCaptureDeviceInput(device:camera),
                      self.session.canAddInput(input),self.session.canAddOutput(self.output) else {
                    self.report("No rear camera. Choose a photo instead.")
                    return
                }
                self.session.beginConfiguration()
                self.session.sessionPreset = .photo
                self.session.addInput(input)
                self.session.addOutput(self.output)
                self.session.commitConfiguration()
                self.device = camera
            }
            self.session.startRunning()
            DispatchQueue.main.async { self.ready = self.session.isRunning }
        }
    }
    func stop() { queue.async { if self.session.isRunning { self.session.stopRunning() } } }
    func capture() {
        ready = false
        queue.async {
            guard let connection = self.output.connection(with:.video),connection.isActive else {
                self.report("Camera interrupted. Reopen Scan or choose a photo."); return
            }
            if connection.isVideoRotationAngleSupported(90) { connection.videoRotationAngle = 90 }
            self.output.capturePhoto(with:AVCapturePhotoSettings(),delegate:self)
        }
    }
    func configure(at point: CGPoint? = nil, zoom: CGFloat? = nil) {
        queue.async {
            guard let device = self.device else { return }
            do {
                try device.lockForConfiguration()
                defer { device.unlockForConfiguration() }
                if let point, device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.autoFocus) {
                    device.focusPointOfInterest = point; device.focusMode = .autoFocus
                }
                if let zoom { device.videoZoomFactor = max(1,min(device.activeFormat.videoMaxZoomFactor,zoom)) }
            } catch { self.report("Couldn’t adjust camera.") }
        }
    }
    func report(_ text: String) { DispatchQueue.main.async { self.issue = text } }
    func photoOutput(_ output: AVCapturePhotoOutput,didFinishProcessingPhoto photo: AVCapturePhoto,error: Error?) {
        let data = photo.fileDataRepresentation()
        DispatchQueue.main.async {
            self.ready = true
            if let data, error == nil { self.frame = data }
            else { self.issue = "No frame captured. Please try again." }
        }
    }
}

final class LensPreview: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    weak var lens: Lens?
    @objc func focus(_ tap: UITapGestureRecognizer) {
        lens?.configure(at:preview.captureDevicePointConverted(fromLayerPoint:tap.location(in:self)))
    }
}

struct Preview: UIViewRepresentable {
    let lens: Lens
    func makeUIView(context: Context) -> LensPreview {
        let view = LensPreview()
        view.lens = lens
        view.preview.videoGravity = .resizeAspect
        view.preview.session = lens.session
        view.addGestureRecognizer(UITapGestureRecognizer(target:view,action:#selector(LensPreview.focus(_:))))
        return view
    }
    func updateUIView(_ uiView: LensPreview,context: Context) {}
}

struct ScanMatch {
    var ids: [Int]
    var missed: Int
    var slots: [Int] = []
}

enum Recognizer {
    // Use spatial colour and contrast when foil or lettering confuses text recognition.
    private static func signature(_ image: CGImage) -> [Float]? {
        let w = 12, h = 16
        var rgb = [UInt8](repeating:0,count:w*h*4)
        let ok = rgb.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data:bytes.baseAddress,width:w,height:h,bitsPerComponent:8,
                bytesPerRow:w*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            context.interpolationQuality = .high
            context.draw(image,in:CGRect(x:0,y:0,width:CGFloat(w),height:CGFloat(h)))
            return true
        }
        guard ok else { return nil }
        let values = rgb.indices.filter { $0 % 4 != 3 }.map { Float(rgb[$0]) }
        let mean = values.reduce(0,+) / Float(values.count)
        let centered = values.map { $0 - mean }
        let norm = centered.reduce(Float(0)) { $0 + $1 * $1 }.squareRoot()
        guard norm > 250 else { return nil }
        return centered.map { $0 / norm }
    }
    private static let gallery: [Int:[Float]] = {
        var gallery = [Int:[Float]]()
        for url in Bundle.main.urls(forResourcesWithExtension:"jpg",subdirectory:"art") ?? [] {
            autoreleasepool {
                guard let id = Int(url.deletingPathExtension().lastPathComponent),
                      let source = CGImageSourceCreateWithURL(url as CFURL,nil),
                      let image = CGImageSourceCreateImageAtIndex(source,0,nil) else { return }
                gallery[id] = signature(image)
            }
        }
        return gallery
    }()
    private static func artwork(_ image: CGImage, catalog: Catalog) -> Int? {
        guard let query = signature(image) else { return nil }
        var best: Float = 0, second: Float = 0
        var winner: Int?
        for (id,ref) in gallery where catalog.items[id]?.type != .sealed {
            var similarity: Float = 0
            for i in ref.indices { similarity += ref[i] * query[i] }
            if similarity > best { second = best; best = similarity; winner = id }
            else { second = max(second,similarity) }
        }
        return best >= 0.88 && best - second >= 0.085 ? winner : nil
    }
    private static let renderer = CIContext(options:[.cacheIntermediates:false])
    static func straighten(_ image: CGImage) -> CGImage {
        let rectangles = VNDetectRectanglesRequest()
        rectangles.minimumAspectRatio = 0.58
        rectangles.maximumAspectRatio = 0.84
        rectangles.minimumConfidence = 0.72
        rectangles.minimumSize = 0.46
        rectangles.maximumObservations = 3
        rectangles.quadratureTolerance = 22
        do { try VNImageRequestHandler(cgImage:image,options:[:]).perform([rectangles]) }
        catch { return image }
        guard let card = rectangles.results?.max(by:{
            $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height
        }), card.boundingBox.height > card.boundingBox.width else { return image }
        let source = CIImage(cgImage:image)
        func corner(_ point: CGPoint) -> CIVector {
            CIVector(x:point.x * source.extent.width,y:point.y * source.extent.height)
        }
        let flat = source.applyingFilter("CIPerspectiveCorrection",parameters:[
            "inputTopLeft":corner(card.topLeft),"inputTopRight":corner(card.topRight),
            "inputBottomLeft":corner(card.bottomLeft),"inputBottomRight":corner(card.bottomRight)
        ])
        return renderer.createCGImage(flat,from:flat.extent) ?? image
    }
    static func identify(_ text: String, in catalog: Catalog) -> Int? {
        let raw = text.lowercased().replacingOccurrences(of:" / ",with:"/")
        let number = raw.range(of:#"[a-z]{0,3}[0-9]{1,4}\s*/\s*[a-z]{0,3}[0-9]{1,4}"#,options:.regularExpression)
            .map { raw[$0].replacingOccurrences(of:" ",with:"") }
        let stem = number?.components(separatedBy:"/").first
        let tokens = Set(simplified(text).split(separator:" ").map(String.init))
        var winner: Int?
        var best = 0
        let candidates = stem.flatMap { catalog.numbers[$0] } ?? catalog.order
        var tied = false
        for id in candidates {
            guard let card = catalog.items[id],card.type == .en else { continue }
            let numberText = card.number.lowercased()
            if let stem, !numberText.hasPrefix(stem + "/") && numberText != stem { continue }
            if number == nil {
                let name = card.short.lowercased().components(separatedBy:" ").first ?? ""
                if name.count < 3 || !tokens.contains(name) { continue }
            }
            let words = simplified(card.short).split(separator:" ").map(String.init)
            let matched = words.filter { tokens.contains($0) }.count
            let nameMatches = !words.isEmpty && matched == words.count
            let exact = numberText == number
            let setMatches = !card.code.isEmpty && tokens.contains(card.code.lowercased())
            guard exact || (nameMatches && (stem != nil || setMatches)) else { continue }
            var score = (exact ? 42 : 9) + (setMatches ? 25 : 0) + (nameMatches ? 22 : 0) + matched * 3
            if card.set.contains("Jumbo") || card.set.contains("Prize Pack") { score -= 8 }
            if score > best { winner = id; best = score; tied = false }
            else if score == best { tied = true }
        }
        return tied ? nil : winner
    }

    static func read(_ bytes: Data, pockets: Int, catalog: Catalog) throws -> ScanMatch {
        let ci = CIImage(data:bytes,options:[.applyOrientationProperty:true])
        guard let ci,let full = renderer.createCGImage(ci,from:ci.extent) else { throw CocoaError(.fileReadCorruptFile) }
        let columns = pockets == 1 ? 1 : pockets == 4 ? 2 : 3
        let rows = pockets / columns
        let width = CGFloat(full.width)/CGFloat(columns),height = CGFloat(full.height)/CGFloat(rows)
        var result = ScanMatch(ids:[],missed:0)
        for pocket in 0..<pockets {
            try Task.checkCancellation()
            let rect = CGRect(x:CGFloat(pocket % columns)*width,y:CGFloat(pocket / columns)*height,width:width,height:height)
            let match: Int? = try autoreleasepool {
                guard let image = full.cropping(to:rect) else { return nil }
                if let match = artwork(image,catalog:catalog) { return match }
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.recognitionLanguages = ["en-US"]
                request.usesLanguageCorrection = false
                request.minimumTextHeight = 0.007
                let flat = straighten(image)
                if let match = artwork(flat,catalog:catalog) { return match }
                try VNImageRequestHandler(cgImage:flat,options:[:]).perform([request])
                let rows = request.results?.compactMap { $0.topCandidates(1).first?.string } ?? []
                if let match = identify(rows.joined(separator:" "),in:catalog) { return match }
                guard let bottom = flat.cropping(to:CGRect(x:0,y:CGFloat(flat.height)*0.76,width:CGFloat(flat.width),height:CGFloat(flat.height)*0.24)) else { return nil }
                let footer = VNRecognizeTextRequest()
                footer.recognitionLevel = .accurate
                footer.usesLanguageCorrection = false
                try VNImageRequestHandler(cgImage:bottom,options:[:]).perform([footer])
                let extra = footer.results?.compactMap { $0.topCandidates(1).first?.string } ?? []
                return identify((extra+rows).joined(separator:" "),in:catalog)
            }
            result.slots.append(match ?? -(pocket+1))
            if let match { result.ids.append(match) } else { result.missed += 1 }
        }
        return result
    }
}

struct ScanScreen: View {
    @EnvironmentObject private var store: Store
    @StateObject private var lens = Lens()
    @State private var photo: PhotosPickerItem?
    @State private var busy = false
    @State private var workingNote = ""
    @State private var pockets = 1
    @State private var zoom = 1
    @State private var reviewing = false
    @State private var manual = false
    @State private var continuous = false
    @State private var lastID: Int?
    @State private var running = false

    var body: some View {
        VStack(spacing:14) {
            Picker("Layout",selection:$pockets) {
                Text("Single").tag(1); Text("2 × 2").tag(4); Text("3 × 3").tag(9); Text("3 × 4").tag(12)
            }.pickerStyle(.segmented).disabled(busy)
            ZStack {
                Color.black
                Preview(lens:lens)
                guide.allowsHitTesting(false)
                if let issue = lens.issue {
                    Text(issue).multilineTextAlignment(.center).foregroundStyle(.white).padding().background(.black.opacity(0.8))
                }
                if busy { ProgressView("Reading on device").tint(.white).foregroundStyle(.white).padding().background(.black.opacity(0.8),in:RoundedRectangle(cornerRadius:15)) }
            }.aspectRatio(3.0/4.0,contentMode:.fit).clipShape(RoundedRectangle(cornerRadius:22))
            Text(workingNote.isEmpty ? (pockets == 1 ? "Fit one English card in the guide. Tap to focus." : "Fill the frame edge to edge with the binder page.") : workingNote)
                .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(3)
            HStack {
                PhotosPicker(selection:$photo,matching:.images) { Image(systemName:"photo.on.rectangle").font(.title2).frame(width:48,height:48) }
                    .accessibilityLabel("Read a photo").disabled(busy)
                Spacer()
                Button { lens.capture() } label: {
                    Circle().fill(Color.ember).frame(width:52,height:52).padding(5).overlay(Circle().stroke(Color.primary,lineWidth:2))
                }.accessibilityLabel("Read cards").disabled(!lens.ready || busy)
                Spacer()
                Button { zoom = zoom == 1 ? 2 : 1; lens.configure(zoom:CGFloat(zoom)) } label: {
                    Text("\(zoom)×").font(.headline).frame(width:48,height:48)
                }
            }
            HStack {
                if pockets == 1 {
                    Toggle("Auto",isOn:$continuous).fixedSize().disabled(!lens.ready && !continuous)
                }
                Spacer()
                Button("Review (\(store.tray.count))") { reviewing = true }.buttonStyle(.borderedProminent).foregroundStyle(.black)
                    .disabled(store.tray.isEmpty || busy)
            }
        }
        .padding(.horizontal,20).padding(.bottom,10)
        .navigationTitle("Scan").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button("Manual") { manual = true }
        }
        .task { running = true; await lens.start() }
        .onDisappear { running = false; lens.stop() }
        .onChange(of:lens.frame) {
            if let data = lens.frame { lens.frame = nil; recognize(data) }
        }
        .onChange(of:photo) {
            guard let photo else { return }
            Task {
                let result = try? await photo.loadTransferable(type: Data.self)
                if let bytes = result {
                    recognize(bytes)
                } else {
                    workingNote = "Couldn’t read this photo."
                }
                self.photo = nil
            }
        }
        .task(id:continuous) {
            guard continuous else { lastID = nil; return }
            while !Task.isCancelled {
                try? await Task.sleep(for:.seconds(2))
                if !Task.isCancelled && running && lens.ready && !busy && !reviewing && !manual && pockets == 1 { lens.capture() }
            }
        }
        .sheet(isPresented:$manual) {
            NavigationStack { Finder { item in store.tray.append(item.id); manual = false } }
        }
        .sheet(isPresented:$reviewing) { ReviewScreen() }
        .sensoryFeedback(.impact(weight:.light),trigger:store.tray.count)
    }
    var guide: some View {
        GeometryReader { proxy in
            let cols = pockets == 1 ? 1 : pockets == 4 ? 2 : 3
            let rows = pockets / cols
            let w = proxy.size.width/CGFloat(cols)
            let h = proxy.size.height/CGFloat(rows)
            ForEach(0..<pockets,id:\.self) { n in
                RoundedRectangle(cornerRadius:pockets == 1 ? 18 : 8)
                    .stroke(.white.opacity(0.72),style:StrokeStyle(lineWidth:1.5,dash:[12,8]))
                    .frame(width:w * 0.91,height:h * 0.94)
                    .position(x:(CGFloat(n % cols)+0.5)*w,y:(CGFloat(n / cols)+0.5)*h)
            }
        }
    }
    func recognize(_ data: Data) {
        guard !busy else { return }
        busy = true
        let library = store.catalog, cells = pockets
        Task {
            defer { busy = false }
            do {
                let result = try await Task.detached(priority:.userInitiated) {
                    try Recognizer.read(data,pockets:cells,catalog:library)
                }.value
                guard let id = result.ids.first, let item = library.items[id] else {
                    lastID = nil
                    workingNote = "No confident match. Reduce glare or use Manual."
                    return
                }
                if continuous && cells == 1 && lastID == id { workingNote = "Already in tray. Show the next card."; return }
                lastID = id
                store.tray.append(contentsOf:result.slots)
                workingNote = cells == 1 ? "\(item.short) · \(store.book.copies(id)) owned. Check the match in Review." :
                    "\(result.ids.count) matches · \(result.missed) unread pockets. Check the tray."
            } catch { workingNote = "Couldn’t read this frame. Try another photo." }
        }
    }
}

struct ReviewScreen: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var replace = false
    @State private var index = 0
    @State private var binder = "Main"
    @State private var condition = "NM"
    var body: some View {
        NavigationStack {
            List {
                Section("Add to") {
                    TextField("Binder",text:$binder)
                    Picker("Condition",selection:$condition) {
                        ForEach(["NM","LP","MP","HP","DMG"],id:\.self) { Text($0).tag($0) }
                    }
                }
                Section("Check each card. Fill or swipe away unread pockets before saving.") {
                    ForEach(Array(store.tray.enumerated()),id:\.offset) { n,id in
                        if let item = store.catalog.items[id] {
                            Button { index = n; replace = true } label: {
                                ItemRow(item:item,note:"\(item.caption) · \(store.book.copies(id)) owned")
                            }.buttonStyle(.plain)
                        } else if id < 0 {
                            Button { index = n; replace = true } label: {
                                Label("Pocket \(-id) · Find manually",systemImage:"questionmark.dashed")
                            }
                        }
                    }.onDelete { store.tray.remove(atOffsets:$0) }
                }
            }
            .navigationTitle("Check matches")
            .toolbar {
                ToolbarItem(placement:.cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItem(placement:.confirmationAction) {
                    Button("Add \(store.tray.filter { $0 > 0 }.count)") {
                        let items = store.tray.compactMap { store.catalog.items[$0] }
                        let ok = store.change { book in
                            for card in items {
                                var lot = Lot(card)
                                lot.binder = binder.isEmpty ? "Main" : binder
                                if card.type != .sealed { lot.condition = condition }
                                book.add(lot)
                            }
                        }
                        if ok { store.tray = []; dismiss() }
                    }.disabled(store.tray.isEmpty || store.tray.contains { $0 < 0 })
                }
            }
            .sheet(isPresented:$replace) {
                NavigationStack { Finder { item in
                    if store.tray.indices.contains(index) { store.tray[index] = item.id }
                    replace = false
                } }
            }
        }
    }
}
