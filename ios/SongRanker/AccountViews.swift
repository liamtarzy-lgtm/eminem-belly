import SwiftUI

enum AccountRoute: Hashable {
    case local(Artist)
    case rank(Artist)
    case list(Artist)
}

extension MobileList {
    var artist: Artist {
        Artist(id: artistId, name: name, slug: nil, color: "#FF5959", songs: [])
    }
}

struct SignInButton: View {
    @Environment(MobileAccount.self) private var account
    @State private var confirming = false

    var body: some View {
        Button {
            confirming = true
        } label: {
            HStack(spacing: 6) {
                if account.loading { ProgressView().controlSize(.small) }
                Text(account.loading ? "Signing in…" : "Sign in")
                    .font(.subheadline.weight(.semibold))
            }
            .foregroundStyle(.black)
            .padding(.horizontal, 18).frame(minHeight: 44)
            .background(Color.coral, in: Capsule())
        }
        .disabled(account.loading)
        .accessibilityIdentifier("sign-in")
        .confirmationDialog("Sign in to SongRanker", isPresented: $confirming, titleVisibility: .visible) {
            Button("Continue with Google") { Task { await account.signIn() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Use the Google account you use on songranker.com. New picks sync with your website lists. Guest rankings stay on this iPhone. New profiles and lists are public by default.")
        }
    }
}

struct AccountSection: View {
    @Environment(MobileAccount.self) private var account
    @Environment(Library.self) private var library
    @State private var signingOut = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if account.signedIn {
                HStack(spacing: 12) {
                    Image(systemName: "person.crop.circle.fill")
                        .font(.largeTitle).foregroundStyle(Color.coral)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(account.user?.name ?? "SongRanker account").font(.headline)
                        if let email = account.user?.email {
                            Text(email).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    Button("Sign out") { signingOut = true }
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44).disabled(account.loading)
                        .accessibilityIdentifier("sign-out")
                        .confirmationDialog("Sign out on this iPhone?", isPresented: $signingOut, titleVisibility: .visible) {
                            Button("Sign out", role: .destructive) { Task { await account.signOut() } }
                            Button("Cancel", role: .cancel) {}
                        }
                }
            } else {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text("Sync your lists").font(.headline)
                        Text("Pick up where you left off on songranker.com.")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                    SignInButton()
                }
            }
            if let error = account.error {
                Text(error).font(.subheadline).foregroundStyle(.secondary)
                if account.signedIn {
                    Button("Try again") { Task { await account.refresh() } }.disabled(account.loading)
                }
            }
        }
        .padding(16)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 20))

        if account.signedIn {
            HStack {
                Label("Website rankings", systemImage: "arrow.triangle.2.circlepath")
                    .font(.headline)
                Spacer()
                if account.loading { ProgressView() }
            }.padding(.top, 6)
            ForEach(account.lists) { list in
                let artist = library.featured.first { $0.id == list.artistId } ?? list.artist
                NavigationLink(value: AccountRoute.list(artist)) {
                    HStack(spacing: 14) {
                        if artist.id == 0 {
                            Vinyl(color: .coral).frame(width: 54)
                        } else {
                            Portrait(artist: artist).frame(width: 54)
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(list.name).font(.headline)
                            Text(rankedCount(list.count)).font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Color.coral)
                    }
                    .padding(14).background(Color.surface, in: RoundedRectangle(cornerRadius: 18))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("list-\(list.artistId)")
            }
            if account.lists.allSatisfy({ $0.artistId == 0 }), !account.loading, account.error == nil {
                Text("Pick an artist in Rank to start a list on your account.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }
}

private func rankedCount(_ count: Int) -> String {
    count == 1 ? "1 song ranked" : "\(count) songs ranked"
}

struct AccountStandings: View {
    let artist: Artist
    let allowRanking: Bool
    @Environment(MobileAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var songs: [MobileSong]?
    @State private var failure: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let failure {
                    SyncError(message: failure) { Task { await reload() } }
                }
                if let songs {
                    if allowRanking {
                        NavigationLink(value: AccountRoute.rank(artist)) {
                            Label(songs.isEmpty ? "Start ranking" : "Keep ranking", systemImage: "play.fill")
                                .font(.headline).foregroundStyle(.black)
                                .frame(maxWidth: .infinity, minHeight: 50)
                                .background(Color.coral, in: Capsule())
                        }
                        .accessibilityIdentifier("rank-online")
                    }
                    if songs.isEmpty {
                        ContentUnavailableView("No songs ranked yet", systemImage: "music.note.list",
                            description: Text(artist.id == 0
                                ? "Rank songs by artist first. Then compare your favorites across artists here."
                                : "Your picks will appear here and on songranker.com."))
                    } else {
                        Text(rankedCount(songs.count)).font(.subheadline).foregroundStyle(.secondary)
                        LazyVStack(spacing: 0) {
                            ForEach(songs) { item in
                                if let rank = item.rank {
                                    SongRankRow(rank: rank, song: item.song, artist: artist)
                                }
                            }
                        }.padding(.horizontal, 12)
                            .background(Color.surface, in: RoundedRectangle(cornerRadius: 20))
                    }
                } else if failure == nil {
                    ProgressView("Loading your ranking…").frame(maxWidth: .infinity).padding(.top, 60)
                }
            }.padding(20)
        }
        .background(Color.canvas)
        .navigationTitle(artist.name).navigationBarTitleDisplayMode(.inline)
        .task(id: phase) { if phase == .active { await reload() } }
        .refreshable { await reload() }
    }

    private func reload() async {
        failure = nil
        do {
            let current = try await account.standings(artistId: artist.id)
            try Task.checkCancellation()
            songs = current
        } catch {
            if !Task.isCancelled { failure = error.localizedDescription }
        }
    }
}

struct AccountRound: View {
    let artist: Artist
    @Environment(MobileAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var round: MobileRound?
    @State private var failure: String?
    @State private var loading = false
    @State private var showList = false
    @State private var feedback = 0

    var body: some View {
        Group {
            if let failure {
                // A lost response may mean the choice already saved. Always
                // fetch the current pair instead of resubmitting the vote.
                SyncError(message: failure) { submit("next") }
            } else if let round, let step = round.step {
                ComparisonBoard(
                    artist: artist, target: step.target.song, opponent: step.opponent.song,
                    canUndo: round.canUndo,
                    choose: { choice in
                        switch choice {
                        case .challenger: submit("win")
                        case .opponent: submit("lose")
                        case .tie: submit("tie")
                        }
                    },
                    undo: { submit("undo") }
                ) {
                    HStack {
                        if loading {
                            ProgressView().controlSize(.small)
                            Text("Syncing…")
                        } else {
                            Label("SongRanker", systemImage: "checkmark.icloud")
                        }
                        Spacer()
                        Text(rankedCount(round.count)).monospacedDigit()
                    }.font(.caption.weight(.medium)).foregroundStyle(.secondary)
                }
                .disabled(loading)
            } else if let round {
                VStack(spacing: 12) {
                    if round.count > 0 {
                        Text("You’re caught up").font(.title.bold()).padding(.top)
                    } else {
                        Text("No matchups available").font(.title2.bold()).padding(.top)
                    }
                    if round.canUndo {
                        Button("Undo last pick", systemImage: "arrow.uturn.backward") { submit("undo") }
                            .accessibilityIdentifier("undo-last")
                    }
                    AccountStandings(artist: artist, allowRanking: false)
                }.disabled(loading)
            } else {
                ProgressView("Finding songs…")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.canvas)
        .navigationTitle(artist.name).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if round?.step != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("View ranking", systemImage: "list.number") { showList = true }
                        .accessibilityIdentifier("standings").disabled(loading)
                }
            }
        }
        .sheet(isPresented: $showList) {
            NavigationStack {
                AccountStandings(artist: artist, allowRanking: false)
                    .toolbar { Button("Done") { showList = false } }
            }.tint(.coral)
        }
        .sensoryFeedback(.selection, trigger: feedback)
        .onChange(of: phase, initial: true) {
            if phase == .active { submit("next") }
        }
    }

    private func submit(_ action: String) {
        guard !loading else { return }
        loading = true
        failure = nil
        let step = action == "next" ? nil : round?.step
        let undoID = action == "undo" ? round?.undoId : nil
        Task {
            defer { loading = false }
            do {
                round = try await account.play(artistId: artist.id, action: action, step: step, undoId: undoID)
                if action != "next" { feedback += 1 }
            } catch {
                round = nil
                failure = error.localizedDescription
            }
        }
    }
}

private struct SyncError: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Couldn’t sync", systemImage: "icloud.slash")
        } description: {
            Text(message)
        } actions: {
            Button("Reload", action: retry)
        }
    }
}
