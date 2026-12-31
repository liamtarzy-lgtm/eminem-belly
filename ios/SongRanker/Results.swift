import SwiftUI

struct Results: View {
    let ranking: Ranking
    var undo: (() -> Void)?
    var restart: (() -> Void)?
    @State private var confirming = false

    private var artist: Artist { ranking.artist }

    private var entries: [(rank: Int, index: Int)] {
        var result = [(Int, Int)]()
        for group in ranking.groups {
            let rank = result.count + 1
            for index in group { result.append((rank, index)) }
        }
        return result
    }

    private var shareText: String {
        let songs = entries.map { "\($0.rank). \(artist.songs[$0.index].title)" }
        let path = artist.slug.map { "rank/\($0)" } ?? ""
        return (["My \(artist.name) ranking"] + songs + ["https://songranker.com/\(path)"])
            .joined(separator: "\n")
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                if ranking.complete {
                    Image(systemName: "trophy.fill").font(.largeTitle).foregroundStyle(.yellow)
                }
                Text(ranking.complete ? "Your ranking" : "Your list so far")
                    .font(.title.bold()).tracking(-0.8)
                if ranking.canUndo {
                    ShareLink(item: shareText) {
                        Label("Share ranking", systemImage: "square.and.arrow.up")
                            .font(.headline).foregroundStyle(.black)
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(Color.coral, in: Capsule())
                    }
                    .accessibilityIdentifier("share")
                } else {
                    Text("Make your first pick to rank both songs.").foregroundStyle(.secondary)
                }
                if ranking.canUndo {
                    VStack(spacing: 0) {
                        ForEach(entries, id: \.index) { entry in
                            SongRankRow(rank: entry.rank, song: artist.songs[entry.index], artist: artist)
                        }
                    }
                    .padding(.horizontal, 12)
                    .background(Color.surface, in: RoundedRectangle(cornerRadius: 20))
                }
                if let undo, let restart {
                    Button("Undo last pick", systemImage: "arrow.uturn.backward", action: undo)
                        .accessibilityIdentifier("undo-last")
                    Button("Start over", role: .destructive) { confirming = true }
                        .confirmationDialog("Clear your \(artist.name) ranking on this iPhone?",
                                            isPresented: $confirming, titleVisibility: .visible) {
                            Button("Clear and restart", role: .destructive, action: restart)
                        }
                }
            }
            .padding(20)
        }
        .frame(maxWidth: .infinity)
        .background(Color.canvas)
    }
}

struct SongRankRow: View {
    let rank: Int
    let song: Song
    let artist: Artist

    var body: some View {
        HStack(spacing: 12) {
            Text("\(rank)").font(.headline.monospacedDigit())
                .foregroundStyle(rank == 1 ? Color.yellow : Color.secondary)
                .frame(minWidth: 26)
            Sleeve(song: song, color: Color(hex: artist.color)).frame(width: 48)
            VStack(alignment: .leading, spacing: 4) {
                Text(song.title).font(.body.weight(.semibold))
                Text(song.album ?? artist.name).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 9)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Rank \(rank), \(song.title)")
    }
}
