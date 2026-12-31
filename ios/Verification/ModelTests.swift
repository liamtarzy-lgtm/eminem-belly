import Foundation

@main
enum ModelTests {
    static func main() throws {
        let file = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? "mobile/artists.json")
        let artists = try JSONDecoder().decode([Artist].self, from: Data(contentsOf: file))
        precondition(artists.count >= 2 && Set(artists.map(\.id)).count == artists.count)
        for artist in artists {
            precondition(artist.songs.count >= 5 && Set(artist.songs.map(\.title)).count == artist.songs.count)
            var ranking = Ranking(artist: artist)
            while !ranking.complete { ranking.choose(.challenger) }
            precondition(ranking.groups == artist.songs.indices.reversed().map { [$0] })
            while ranking.canUndo { ranking.undo() }
            precondition(ranking == Ranking(artist: artist))
        }

        try testOrderings()
        try testStorage(artists)
        try testCatalog()
        print("SongRanker model passed for \(artists.count) bundled artists, ties, undo, storage and metadata.")
    }

    // Exhaust all assignments of five songs to three different preference levels.
    private static func testOrderings() throws {
        let artist = Artist(id: 1, name: "Test", slug: nil, color: "#FF5959",
                            songs: (0..<5).map { Song(title: "Track \($0)") })
        for code in 0..<243 {
            let scores = [1, 3, 9, 27, 81].map { (code / $0) % 3 }
            var ranking = Ranking(artist: artist)
            var steps = 0
            while let next = ranking.challenger, let opponent = ranking.opponent {
                precondition(next == ranking.placed && next > opponent && steps < 8)
                let before = ranking
                let choice: Ranking.Choice = scores[next] == scores[opponent] ? .tie
                    : scores[next] < scores[opponent] ? .challenger : .opponent
                ranking.choose(choice)
                let encoded = try JSONEncoder().encode(ranking)
                var restored = try JSONDecoder().decode(Ranking.self, from: encoded)
                precondition(restored == ranking)
                restored.undo()
                precondition(restored == before)
                steps += 1
            }
            let expected = (0..<3).map { score in scores.indices.filter { scores[$0] == score } }
                .filter { !$0.isEmpty }
            precondition(ranking.complete && ranking.groups == expected)
            let final = ranking
            ranking.choose(.tie)
            precondition(ranking == final)
        }
    }

    private static func testStorage(_ artists: [Artist]) throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = RankingStore(directory: folder)
        var loaded = try store.load()
        precondition(loaded.isEmpty)
        var first = Ranking(artist: artists[0])
        first.choose(.challenger)
        first.choose(.challenger)
        precondition(first.placed == 2 && first.challenger == 2 && first.opponent == 1)
        let second = Ranking(artist: artists[1])
        try store.save([second, first])
        loaded = try RankingStore(directory: folder).load()
        precondition(loaded == [second, first])

        let file = folder.appending(path: "rankings-v1.json")
        let row = String(decoding: try JSONEncoder().encode(first), as: UTF8.self)
        try Data("[{},\(row),null,\(row)]".utf8).write(to: file)
        loaded = try store.load()
        precondition(loaded == [first])
        try Data("broken".utf8).write(to: file)
        do {
            _ = try store.load()
            preconditionFailure("Invalid JSON must surface a read error.")
        } catch is DecodingError {}
    }

    private static func testCatalog() throws {
        let hits = #"{"data":[{"id":9,"name":" One "},{"id":9,"name":"Duplicate"},{"id":0,"name":"Invalid"}]}"#
        let artists = try Catalog.artists(from: Data(hits.utf8))
        precondition(artists.count == 1 && artists[0].name == "One" && artists[0].songs.isEmpty)
        precondition((try? Catalog.artists(from: Data(#"{"error":{"code":4}}"#.utf8))) == nil)
        let tracks = """
        {"data":[
          {"title":"First","album":{"title":"A","cover_medium":"https://cdn-images.dzcdn.net/test.jpg"}},
          {"title":"FIRST (feat. One)"},{"title":"Second (Live)"},{"title":"Third - Remix"},
          {"title":"Live Again","album":{"cover_medium":"https://example.com/untrusted.jpg"}},
          {"title":"雪"}
        ]}
        """
        let artist = try Catalog.tracks(from: Data(tracks.utf8), for: artists[0])
        precondition(artist.songs.map(\.title) == ["First", "Live Again", "雪"])
        precondition(artist.songs[0].artURL != nil && artist.songs[1].artURL == nil)
        let single = Data(#"{"data":[{"title":"Solo"}]}"#.utf8)
        precondition((try? Catalog.tracks(from: single, for: artists[0])) == nil)
    }
}
