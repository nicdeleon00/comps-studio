import SwiftUI
import UniformTypeIdentifiers

struct SettingsScreen: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var importing = false
    @State private var exporting = false
    @State private var restore = false
    @State private var pending: Book?
    @State private var issue = ""

    var body: some View {
        NavigationStack {
            Form {
                Picker("Appearance",selection:Binding(get:{store.book.theme ?? "system"},set:{ value in
                    _ = store.change { $0.theme = value }
                })) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                Section {
                    NavigationLink { AccountScreen() } label: {
                        Label("Account & friends",systemImage:"person.2")
                    }
                    if store.conflict != nil {Text("Two libraries changed. Choose a copy.")}
                    else if store.onlineBook?.pending != nil {Text("Changes pending sync")}
                    else if store.member != nil {Text("Signed in").foregroundStyle(.secondary)}
                }
                Section {
                    LabeledContent("Products",value:store.catalog.items.count.formatted())
                    LabeledContent("Feed date",value:store.catalog.timestamp.formatted(date:.abbreviated,time:.shortened))
                    if store.working { ProgressView() }
                    else { Button("Refresh catalog") { Task { await store.refresh() } } }
                    if let source = URL(string:"https://openapi.tcgtracking.com/") {
                        Link("Open TCG API",destination:source)
                    }
                } header: { Text("Market data") } footer: {
                    Text("USD estimates from the public Comps price feed. Prices by condition depend on availability. Check current listings before trading.")
                }
                Section {
                    Button("Export Comps backup") { exporting = true }
                    Button("Restore from file") { importing = true }
                    if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                } header: { Text("Library") } footer: {
                    Text("Export a backup before replacing this library. Account changes sync to your other devices.")
                }
                Section("Scanning") {
                    Text("Card text is recognized on this iPhone. Scan photos are never uploaded. Only product IDs are saved in the review tray.")
                }
            }
            .navigationTitle("Settings")
            .toolbar { Button("Done") { dismiss() } }
            .fileExporter(isPresented:$exporting,document:Backup(store.book),contentType:.json,defaultFilename:"comps") { result in
                if case .failure = result { issue = "Couldn’t export this backup." }
            }
            .fileImporter(isPresented:$importing,allowedContentTypes:[.json]) { result in
                do {
                    let url = try result.get()
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    let book = try Book.decode(Data(contentsOf:url))
                    let ids = book.lots.map { $0.product } + book.sales.map { $0.lot.product }
                    guard ids.allSatisfy({ store.catalog.items[$0] != nil }) else { throw CocoaError(.fileReadCorruptFile) }
                    pending = book
                    restore = true
                } catch { issue = "Couldn’t read the backup. Check the file and refresh the catalog." }
            }
            .confirmationDialog("Replace this library with \(pending?.lots.count ?? 0) entries?",isPresented:$restore,titleVisibility:.visible) {
                Button("Replace library",role:.destructive) {
                    if let pending { issue = store.change(restoring:true) { $0 = pending } ? "Backup restored." : "Restore failed." }
                }
            }
        }
    }
}
