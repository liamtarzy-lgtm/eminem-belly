import AuthenticationServices
import CryptoKit
import Observation
import Security
import UIKit

struct MobileUser: Decodable {
    let id: String
    let name: String?
    let email: String?
}

struct MobileList: Decodable, Identifiable, Hashable {
    let artistId: Int
    let name: String
    var count: Int
    var id: Int { artistId }
}

struct MobileSong: Decodable, Identifiable, Hashable {
    let id: Int
    let title: String
    let album: String?
    let artURL: URL?
    let rank: Int?

    var song: Song { Song(title: title, album: album, artURL: artURL) }
}

struct MobileStep: Decodable {
    let sessionId: Int
    let target: MobileSong
    let opponent: MobileSong
}

struct MobileRound: Decodable {
    let step: MobileStep?
    let count: Int
    let canUndo: Bool
    let undoId: Int?
}

private enum AccountError: LocalizedError {
    case login, storage, expired, stale, unavailable

    var errorDescription: String? {
        switch self {
        case .login: "Couldn’t finish signing in. Please try again."
        case .storage: "Couldn’t update your sign-in in Keychain. Unlock your iPhone and try again."
        case .expired: "Your session ended. Sign in again to sync your rankings."
        case .stale: "Your ranking changed. Reload to see the latest matchup."
        case .unavailable: "Couldn’t reach SongRanker. Check your connection and try again."
        }
    }
}

@MainActor @Observable
final class MobileAccount {
    private(set) var user: MobileUser?
    private(set) var lists: [MobileList] = []
    private(set) var loading = false
    var error: String?
    var signedIn: Bool { token != nil }

    private var token: String?
    private var revision = 0

    #if DEBUG
    private var fixture: TestLibrary?
    #endif

    init() {
        #if DEBUG
        let environment = ProcessInfo.processInfo.environment
        if let value = environment["RANKING_TEST_ID"], UUID(uuidString: value) != nil {
            let library = TestLibrary()
            fixture = library
            if environment["RANKING_TEST_ACCOUNT"] == "1" {
                token = "test"
                user = MobileUser(id: "test", name: "Taylor", email: nil)
                lists = library.lists
            }
            return
        }
        #endif
        do { token = try AccountKeychain.read() }
        catch { self.error = error.localizedDescription }
    }

    func signIn() async {
        guard !signedIn, !loading else { return }
        #if DEBUG
        guard fixture == nil else { return }
        #endif
        loading = true
        error = nil
        defer { loading = false }
        do {
            let login = try await WebLogin.start()
            let data = try await MobileAPI.send("session", method: "POST", body: JSONEncoder().encode(login))
            struct Session: Decodable { let token: String }
            guard let value = try? JSONDecoder().decode(Session.self, from: data).token,
                  !value.isEmpty else { throw AccountError.login }
            do {
                try AccountKeychain.save(value)
            } catch {
                await MobileAPI.revoke(value)
                throw error
            }
            token = value
            await loadLists(value)
        } catch is CancellationError {
            // Dismissing the browser leaves the guest library unchanged.
        } catch {
            self.error = error.localizedDescription
        }
    }

    func signOut() async {
        guard let token else { return }
        #if DEBUG
        if fixture != nil { clear(); return }
        #endif
        // Drop local access even when the device cannot reach the server.
        clear()
        await MobileAPI.revoke(token)
    }

    private func clear() {
        revision += 1
        token = nil
        user = nil
        lists = []
        loading = false
        error = nil
        #if DEBUG
        if fixture != nil { return }
        #endif
        do { try AccountKeychain.delete() }
        catch { self.error = error.localizedDescription }
    }

    func refresh() async {
        guard !loading, let token else { return }
        #if DEBUG
        if let fixture { lists = fixture.lists; return }
        #endif
        loading = true
        await loadLists(token)
        if self.token == token { loading = false }
    }

    private func loadLists(_ token: String) async {
        struct Library: Decodable { let user: MobileUser; let lists: [MobileList] }
        do {
            var snapshot: Library
            // A vote on this device while this request was in flight can change
            // counts or add a list. Read the latest state before showing it.
            var version: Int
            repeat {
                version = revision
                snapshot = try await rankings()
            } while version != revision
            user = snapshot.user
            lists = snapshot.lists
            error = nil
        } catch {
            if self.token == token, !Task.isCancelled {
                self.error = error.localizedDescription
            }
        }
    }

    func standings(artistId: Int) async throws -> [MobileSong] {
        #if DEBUG
        if let fixture, signedIn { return artistId == 13 ? fixture.songs : [] }
        #endif
        struct Standings: Decodable { let items: [MobileSong] }
        let board: Standings = try await rankings(artistId: artistId)
        return board.items
    }

    func play(artistId: Int, action: String = "next", step: MobileStep? = nil,
              undoId: Int? = nil) async throws -> MobileRound {
        #if DEBUG
        if let fixture, signedIn {
            let round = fixture.play(action: action)
            lists = fixture.lists
            return round
        }
        #endif
        struct Move: Encodable {
            let artistId: Int
            let action: String
            let sessionId, targetId, opponentId, undoId: Int?
        }
        let choice = ["win", "lose", "tie"].contains(action) ? step : nil
        let move = Move(artistId: artistId, action: action, sessionId: choice?.sessionId,
                        targetId: choice?.target.id, opponentId: choice?.opponent.id,
                        undoId: action == "undo" ? undoId : nil)
        let round: MobileRound = try await rankings(body: JSONEncoder().encode(move))
        revision += 1
        if let index = lists.firstIndex(where: { $0.artistId == artistId }) {
            lists[index].count = round.count
        } else {
            Task { await refresh() }
        }
        return round
    }

    private func rankings<T: Decodable>(artistId: Int? = nil, body: Data? = nil) async throws -> T {
        guard let current = token else { throw AccountError.expired }
        do {
            let data = try await MobileAPI.send("rankings", method: body == nil ? "GET" : "POST",
                                                 token: current, artistId: artistId, body: body)
            try Task.checkCancellation()
            guard token == current else { throw CancellationError() }
            return try JSONDecoder().decode(T.self, from: data)
        } catch AccountError.expired {
            if token == current {
                clear()
                error = AccountError.expired.localizedDescription
            }
            throw AccountError.expired
        } catch is DecodingError {
            throw AccountError.unavailable
        }
    }
}

private enum MobileAPI {
    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 25
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    static func send(_ path: String, method: String, token: String? = nil,
                     artistId: Int? = nil, body: Data? = nil) async throws -> Data {
        var url = URL(string: "https://songranker.com/api/mobile/")!.appending(path: path)
        if let artistId { url.append(queryItems: [URLQueryItem(name: "artistId", value: String(artistId))]) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: request)
        switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
        case 200..<300: return data
        case 401: throw token == nil ? AccountError.login : AccountError.expired
        case 409: throw AccountError.stale
        default: throw AccountError.unavailable
        }
    }

    static func revoke(_ token: String) async {
        _ = try? await send("session", method: "DELETE", token: token)
    }
}

private enum AccountKeychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.songranker.ios",
        kSecAttrAccount as String: "mobile-session"
    ]

    static func read() throws -> String? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data,
              let token = String(data: data, encoding: .utf8) else { throw AccountError.storage }
        return token
    }

    static func save(_ token: String) throws {
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = Data(token.utf8)
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw AccountError.storage }
    }

    static func delete() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw AccountError.storage }
    }
}

@MainActor
private final class WebLogin: NSObject, ASWebAuthenticationPresentationContextProviding {
    struct Exchange: Encodable {
        let code: String
        let verifier: String
    }

    private let scheme = "com.songranker.ios"
    private let window: UIWindow
    private var browser: ASWebAuthenticationSession?
    private var pending: CheckedContinuation<URL, Error>?

    private init(window: UIWindow) { self.window = window }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }

    static func start() async throws -> Exchange {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let window = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow
        else { throw AccountError.login }
        return try await WebLogin(window: window).authorize()
    }

    private func authorize() async throws -> Exchange {
        let verifier = try randomString()
        let state = try randomString()
        let challenge = base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        let start = URL(string: "https://songranker.com/mobile/connect")!.appending(queryItems: [
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "challenge", value: challenge)
        ])
        let callback = try await open(start)
        try Task.checkCancellation()
        guard let parts = URLComponents(url: callback, resolvingAgainstBaseURL: false),
              parts.scheme == scheme, parts.host == "auth", parts.path.isEmpty,
              parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil,
              let query = parts.queryItems, query.count == 2,
              query.first(where: { $0.name == "state" })?.value == state,
              let code = query.first(where: { $0.name == "code" })?.value, !code.isEmpty
        else { throw AccountError.login }
        return Exchange(code: code, verifier: verifier)
    }

    private func open(_ start: URL) async throws -> URL {
        try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                pending = continuation
                let session = ASWebAuthenticationSession(url: start, callbackURLScheme: scheme) { url, error in
                    Task { @MainActor in
                        if let url {
                            self.finish(.success(url))
                        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                            self.finish(.failure(CancellationError()))
                        } else {
                            self.finish(.failure(AccountError.login))
                        }
                    }
                }
                session.presentationContextProvider = self
                browser = session
                if !session.start() { finish(.failure(AccountError.login)) }
            }
        } onCancel: {
            Task { @MainActor in
                self.browser?.cancel()
                self.finish(.failure(CancellationError()))
            }
        }
    }

    private func finish(_ result: Result<URL, Error>) {
        pending?.resume(with: result)
        pending = nil
        browser = nil
    }

    private func randomString() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess
        else { throw AccountError.login }
        return base64URL(Data(bytes))
    }

    private func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

#if DEBUG
// UI test launches never read a real session or write to the website.
private final class TestLibrary {
    private var placed = false

    var lists: [MobileList] {
        [MobileList(artistId: 13, name: "Eminem", count: songs.count),
         MobileList(artistId: 0, name: "All songs", count: 0)]
    }

    var songs: [MobileSong] {
        var items = [MobileSong(id: 1, title: "Lose Yourself", album: nil, artURL: nil, rank: 1)]
        if placed { items.append(stan) }
        items.append(MobileSong(id: 2, title: "Mockingbird", album: nil, artURL: nil, rank: placed ? 3 : 2))
        return items
    }

    private let stan = MobileSong(id: 3, title: "Stan", album: nil, artURL: nil, rank: 2)

    func play(action: String) -> MobileRound {
        if action == "undo" { placed = false }
        if action == "win" { placed = true }
        let step = placed ? nil : MobileStep(sessionId: 101, target: stan, opponent: songs[1])
        return MobileRound(step: step, count: songs.count, canUndo: placed, undoId: placed ? 101 : nil)
    }
}
#endif
