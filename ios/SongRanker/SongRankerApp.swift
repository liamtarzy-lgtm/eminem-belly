import SwiftUI

@main
struct SongRankerApp: App {
    @State private var library = Library()

    var body: some Scene {
        WindowGroup {
            NavigationStack {
                TabView {
                    Home()
                        .tabItem { Label("Rank", systemImage: "opticaldisc.fill") }
                    SavedLists()
                        .tabItem { Label("My lists", systemImage: "list.number") }
                }
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: Artist.self) { artist in
                    RoundScreen(artist: artist)
                }
            }
            .environment(library)
            .preferredColorScheme(.dark)
            .tint(.coral)
            .alert("Couldn’t save your lists", isPresented: $library.saveFailed) {
                Button("Try again") { library.save() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Changes are only in memory. Check available storage and try again before closing SongRanker.")
            }
        }
    }
}

@Observable
final class Library {
    let featured: [Artist]
    private let store: RankingStore
    private(set) var rankings: [Ranking] = []
    private(set) var loadFailed = false
    var saveFailed = false

    init() {
        #if DEBUG
        // UI tests exercise real writes without touching the user's saved lists.
        if let testID = ProcessInfo.processInfo.environment["RANKING_TEST_ID"], let id = UUID(uuidString: testID) {
            store = RankingStore(directory: URL.temporaryDirectory.appending(path: id.uuidString))
        } else {
            store = RankingStore()
        }
        #else
        store = RankingStore()
        #endif
        featured = (try? Catalog.bundled()) ?? []
        load()
    }

    func load() {
        do {
            rankings = try store.load()
            loadFailed = false
        } catch {
            loadFailed = true
        }
    }

    func ranking(for artist: Artist) -> Ranking? {
        rankings.first { $0.artist.id == artist.id }
    }

    func update(_ ranking: Ranking) {
        rankings.removeAll { $0.artist.id == ranking.artist.id }
        if ranking.canUndo { rankings.insert(ranking, at: 0) }
        save()
    }

    func save() {
        guard !loadFailed else { return }
        do { try store.save(rankings) }
        catch { saveFailed = true }
    }
}
