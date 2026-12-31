import Foundation

struct Ranking: Codable, Hashable {
    enum Choice: String, Codable { case challenger, opponent, tie }

    let artist: Artist
    private var choices: [Choice] = []
    private(set) var groups: [[Int]]
    private var low = 0
    private var high: Int

    init(artist: Artist) {
        self.artist = artist
        groups = artist.songs.isEmpty ? [] : [[0]]
        high = groups.count
    }

    var placed: Int { groups.reduce(0) { $0 + $1.count } }
    var complete: Bool { placed == artist.songs.count }
    var challenger: Int? { complete ? nil : placed }
    private var midpoint: Int { (low + high) / 2 }
    var opponent: Int? { complete ? nil : groups[midpoint][0] }
    var canUndo: Bool { !choices.isEmpty }

    // Binary search over tied groups. Each group has one representative
    // so a new song can never split a tie.
    mutating func choose(_ choice: Choice) {
        guard let next = challenger else { return }
        choices.append(choice)
        if choice == .tie {
            groups[midpoint].append(next)
        } else {
            if choice == .challenger {
                high = midpoint
            } else {
                low = midpoint + 1
            }
            guard low == high else { return }
            groups.insert([next], at: low)
        }
        low = 0
        high = groups.count
    }

    mutating func undo() {
        guard canUndo else { return }
        var previous = Ranking(artist: artist)
        for choice in choices.dropLast() { previous.choose(choice) }
        self = previous
    }

    // Keep the original song order and decisions. Replaying them restores
    // even a partial insertion and avoids trusting persisted array indices.
    private enum CodingKeys: CodingKey { case artist, choices }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        self.init(artist: try values.decode(Artist.self, forKey: .artist))
        guard artist.id > 0, artist.songs.count >= 2 else {
            throw DecodingError.dataCorruptedError(forKey: .artist, in: values,
                                                    debugDescription: "Invalid ranking artist")
        }
        for choice in try values.decode([Choice].self, forKey: .choices) {
            guard !complete else {
                throw DecodingError.dataCorruptedError(forKey: .choices, in: values,
                                                        debugDescription: "Extra picks after completion")
            }
            choose(choice)
        }
    }
}

struct RankingStore {
    private let file: URL

    init(directory: URL? = nil) {
        let root = directory ?? URL.applicationSupportDirectory.appending(path: "SongRanker")
        file = root.appending(path: "rankings-v1.json")
    }

    // An unreadable entry shouldn't hide the other artists.
    private struct Entry: Decodable {
        let ranking: Ranking?
        init(from decoder: Decoder) { ranking = try? Ranking(from: decoder) }
    }

    func load() throws -> [Ranking] {
        let data: Data
        do {
            data = try Data(contentsOf: file)
        } catch CocoaError.fileReadNoSuchFile {
            return []
        }
        var seen = Set<Int>()
        return try JSONDecoder().decode([Entry].self, from: data)
            .compactMap(\.ranking)
            .filter { seen.insert($0.artist.id).inserted }
    }

    func save(_ rankings: [Ranking]) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        try JSONEncoder().encode(rankings).write(to: file, options: .atomic)
    }
}
