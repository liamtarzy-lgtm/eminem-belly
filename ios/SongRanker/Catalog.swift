import Foundation

struct Artist: Identifiable, Codable, Hashable {
    let id: Int
    let name: String
    let slug: String?
    let color: String
    let songs: [Song]
}

struct Song: Codable, Hashable {
    let title: String
    var album: String? = nil
    var artURL: URL? = nil
}

enum Catalog {
    private enum Failure: LocalizedError {
        case unavailable, tooFewSongs

        var errorDescription: String? {
            switch self {
            case .unavailable: "Couldn’t load the music catalog. Try again in a moment."
            case .tooFewSongs: "This artist needs at least two different songs to rank."
            }
        }
    }

    static func bundled() throws -> [Artist] {
        guard let url = Bundle.main.url(forResource: "artists", withExtension: "json") else {
            throw Failure.unavailable
        }
        return try JSONDecoder().decode([Artist].self, from: Data(contentsOf: url))
    }

    static func search(_ query: String) async throws -> [Artist] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !term.isEmpty else { return [] }
        let data = try await request(path: "/search/artist", limit: 10, term: term)
        return try artists(from: data)
    }

    static func tracks(for artist: Artist) async throws -> Artist {
        if !artist.songs.isEmpty { return artist }
        let data = try await request(path: "/artist/\(artist.id)/top", limit: 50)
        return try tracks(from: data, for: artist)
    }

    private static func request(path: String, limit: Int, term: String? = nil) async throws -> Data {
        var url = URLComponents()
        url.scheme = "https"
        url.host = "api.deezer.com"
        url.path = path
        url.queryItems = [URLQueryItem(name: "limit", value: String(limit))]
        if let term {
            url.queryItems?.append(URLQueryItem(name: "q", value: term))
            url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let endpoint = url.url else { throw Failure.unavailable }
        let request = URLRequest(url: endpoint, timeoutInterval: 12)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Failure.unavailable }
        return data
    }

    // The catalog can return errors in a 200 response with no data array.
    private struct Page<Item: Decodable>: Decodable {
        let data: [Item]
    }

    static func artists(from data: Data) throws -> [Artist] {
        struct Hit: Decodable {
            let id: Int
            let name: String
        }
        guard let page = try? JSONDecoder().decode(Page<Hit>.self, from: data) else {
            throw Failure.unavailable
        }
        var seen = Set<Int>()
        return page.data.compactMap { hit in
            let name = hit.name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard hit.id > 0, !name.isEmpty, seen.insert(hit.id).inserted else { return nil }
            return Artist(id: hit.id, name: name, slug: nil, color: "#FF5959", songs: [])
        }
    }

    static func tracks(from data: Data, for artist: Artist) throws -> Artist {
        struct Track: Decodable {
            struct Album: Decodable {
                let title: String?
                let cover_medium: String?
            }
            let title: String
            let album: Album?
        }
        guard let page = try? JSONDecoder().decode(Page<Track>.self, from: data) else {
            throw Failure.unavailable
        }
        var songs: [Song] = []
        var seen = Set<String>()
        for track in page.data {
            let title = track.title.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let key = songKey(title), seen.insert(key).inserted else { continue }
            let cover = track.album?.cover_medium.flatMap(URL.init(string:))
            let useCover = cover?.scheme == "https" && cover?.host?.hasSuffix(".dzcdn.net") == true
            songs.append(Song(title: title, album: track.album?.title, artURL: useCover ? cover : nil))
            if songs.count == 20 { break }
        }
        guard songs.count >= 2 else { throw Failure.tooFewSongs }
        return Artist(id: artist.id, name: artist.name, slug: artist.slug, color: artist.color, songs: songs)
    }

    // Prefer the first hit for each title, ignoring credit and release suffixes.
    private static func songKey(_ title: String) -> String? {
        let variant = #"(?i)\b(remix(ed)?|karaoke|instrumental|demo|sped ?up|slowed|radio edit|tribute|acapella)\b|(?:[(\[]| - )\s*live\b"#
        guard title.range(of: variant, options: .regularExpression) == nil else { return nil }
        let key = title.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .replacingOccurrences(of: #"\s*(?:\([^)]*\)|\[[^\]]*\]| - .*)"#, with: "", options: .regularExpression)
            .filter { $0.isLetter || $0.isNumber }
        return key.isEmpty ? nil : key
    }
}
