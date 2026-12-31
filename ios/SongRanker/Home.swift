import SwiftUI

struct Home: View {
    @Environment(Library.self) private var library
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var query = ""
    @State private var online: [Artist] = []
    @State private var searching = false
    @State private var offline = false
    @FocusState private var focused: Bool

    private var term: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var artists: [Artist] {
        if term.isEmpty { return library.featured }
        let local = library.rankings.map(\.artist) + library.featured
        var seen = Set<Int>()
        return (local.filter { $0.name.localizedStandardContains(term) } + online).compactMap { artist in
            guard seen.insert(artist.id).inserted else { return nil }
            return local.first { $0.id == artist.id } ?? artist
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Wordmark()
                VStack(alignment: .leading, spacing: 14) {
                    Text("Pick an artist")
                        .font(.largeTitle.bold()).tracking(-1.2)
                    HStack(spacing: 10) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                        TextField("Search any artist", text: $query)
                            .autocorrectionDisabled().submitLabel(.search).focused($focused)
                            .accessibilityIdentifier("search")
                        if !query.isEmpty {
                            Button {
                                query = ""
                                focused = false
                            } label: {
                                Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                            }.accessibilityLabel("Clear search")
                        }
                    }
                    .padding(15).background(Color.surface, in: RoundedRectangle(cornerRadius: 15))
                    .overlay(RoundedRectangle(cornerRadius: 15)
                        .stroke(focused ? Color.coral : .white.opacity(0.08)))
                }

                if term.isEmpty, let recent = library.rankings.first(where: { !$0.complete }) {
                    ArtistRow(ranking: recent)
                }
                HStack {
                    Text(term.isEmpty ? "Featured artists" : "Search results").font(.headline)
                    Spacer()
                    if searching { ProgressView() }
                }
                if offline {
                    Text("Online search is unavailable. You can still rank artists on this iPhone.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                if artists.isEmpty, !searching {
                    ContentUnavailableView.search(text: term)
                } else {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 16, alignment: .top),
                                              count: typeSize.isAccessibilitySize ? 2 : 3), spacing: 24) {
                        ForEach(artists) { artist in
                            NavigationLink(value: artist) {
                                VStack(spacing: 10) {
                                    Portrait(artist: artist)
                                        .overlay(alignment: .bottomTrailing) {
                                            if library.ranking(for: artist)?.complete == true {
                                                Image(systemName: "checkmark.circle.fill")
                                                    .foregroundStyle(Color.canvas, Color.coral)
                                                    .font(.title2).background(Color.canvas, in: Circle())
                                            }
                                        }
                                    Text(artist.name).font(.subheadline.weight(.semibold))
                                        .lineLimit(typeSize.isAccessibilitySize ? 3 : 1).minimumScaleFactor(0.78)
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("artist-\(artist.id)")
                        }
                    }
                }
                Text("Artist search and artwork from Deezer")
                    .font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 20).padding(.vertical, 16)
        }
        .scrollDismissesKeyboard(.immediately)
        .background(Color.canvas)
        .task(id: term) { await search(term) }
    }

    private func search(_ input: String) async {
        online = []
        offline = false
        searching = input.count >= 2
        guard searching else { return }
        do {
            try await Task.sleep(for: .milliseconds(350))
            let results = try await Catalog.search(input)
            try Task.checkCancellation()
            online = results
        } catch {
            guard !Task.isCancelled else { return }
            offline = true
        }
        searching = false
    }
}

struct SavedLists: View {
    @Environment(Library.self) private var library
    @State private var deleting: Artist?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("My lists").font(.largeTitle.bold()).tracking(-1.2)
                Text("Saved on this iPhone").font(.subheadline).foregroundStyle(.secondary)
                if library.rankings.isEmpty {
                    ContentUnavailableView("No rankings yet", systemImage: "list.number",
                        description: Text("Pick an artist in Rank and make your first choice."))
                        .padding(.vertical, 60)
                }
                ForEach(library.rankings, id: \.artist.id) { ranking in
                    ArtistRow(ranking: ranking)
                        .contextMenu {
                            Button("Delete list", systemImage: "trash", role: .destructive) {
                                deleting = ranking.artist
                            }
                        }
                }
                Link(destination: URL(string: "https://songranker.com/list")!) {
                    Label("Open website rankings", systemImage: "arrow.up.right.square")
                        .font(.subheadline.weight(.semibold))
                }.padding(.top, 10)
                Text("Website accounts keep separate lists. Your picks here stay on this device.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
        }
        .background(Color.canvas)
        .confirmationDialog("Delete this list?", isPresented: Binding(
            get: { deleting != nil }, set: { if !$0 { deleting = nil } }
        ), titleVisibility: .visible, presenting: deleting) { artist in
            Button("Delete \(artist.name) list", role: .destructive) {
                library.update(Ranking(artist: artist))
            }
        }
    }
}

private struct ArtistRow: View {
    let ranking: Ranking

    var body: some View {
        NavigationLink(value: ranking.artist) {
            HStack(spacing: 14) {
                Portrait(artist: ranking.artist).frame(width: 54)
                VStack(alignment: .leading, spacing: 5) {
                    Text(ranking.artist.name).font(.headline)
                    Text(ranking.complete ? "View all \(ranking.placed) songs" :
                         "Continue · \(ranking.placed) of \(ranking.artist.songs.count) ranked")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: ranking.complete ? "list.number" : "arrow.right.circle.fill")
                    .font(.title2).foregroundStyle(Color.coral)
            }
            .padding(14).background(Color.surface, in: RoundedRectangle(cornerRadius: 18))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("resume-\(ranking.artist.id)")
    }
}
