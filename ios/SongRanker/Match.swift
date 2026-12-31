import SwiftUI

struct RoundScreen: View {
    let artist: Artist
    @Environment(Library.self) private var library
    @Environment(MobileAccount.self) private var account
    @State private var loaded: Artist?
    @State private var failure: String?
    @State private var attempts = 0

    var body: some View {
        Group {
            if library.loadFailed {
                ContentUnavailableView {
                    Label("Can’t open your saved lists", systemImage: "folder.badge.questionmark")
                } description: {
                    Text("Your existing rankings haven’t been changed.")
                } actions: {
                    Button("Try again") { library.load() }
                }
            } else if let loaded {
                Match(ranking: library.ranking(for: loaded) ?? Ranking(artist: loaded))
            } else if let failure {
                ContentUnavailableView {
                    Label("Can’t load songs", systemImage: "music.note")
                } description: {
                    Text(failure)
                } actions: {
                    Button("Try again") { attempts += 1 }
                }
            } else {
                ProgressView("Finding songs…")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.canvas)
        .navigationTitle(artist.name).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if account.signedIn {
                ToolbarItem(placement: .principal) {
                    VStack(spacing: 1) {
                        Text(artist.name).font(.headline).lineLimit(1)
                        Text("On this iPhone").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .task(id: attempts) {
            guard loaded == nil else { return }
            failure = nil
            do {
                let fullArtist = try await Catalog.tracks(for: artist)
                try Task.checkCancellation()
                loaded = fullArtist
            } catch {
                if !Task.isCancelled { failure = error.localizedDescription }
            }
        }
    }
}

private struct Match: View {
    @Environment(Library.self) private var library
    @State var ranking: Ranking
    @State private var showList = false
    @State private var feedback = 0

    var body: some View {
        Group {
            if let top = ranking.challenger, let bottom = ranking.opponent {
                let group = ranking.groups.first { $0.first == bottom } ?? []
                ComparisonBoard(
                    artist: ranking.artist, target: ranking.artist.songs[top], opponent: ranking.artist.songs[bottom],
                    opponentGroup: group, canUndo: ranking.canUndo,
                    choose: { choice in update { $0.choose(choice) } }, undo: { update { $0.undo() } }
                ) { progress }
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            showList = true
                        } label: {
                            Label("View ranking", systemImage: "list.number")
                        }
                        .accessibilityIdentifier("standings")
                    }
                }
            } else {
                Results(ranking: ranking, undo: { update { $0.undo() } }, restart: {
                    update { $0 = Ranking(artist: $0.artist) }
                })
            }
        }
        .sensoryFeedback(.selection, trigger: feedback)
        .sheet(isPresented: $showList) {
            NavigationStack {
                Results(ranking: ranking)
                    .navigationTitle(ranking.artist.name)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        Button("Done") { showList = false }
                    }
            }.tint(.coral)
        }
    }

    private var progress: some View {
        let ranked = ranking.canUndo ? ranking.placed : 0
        return HStack(spacing: 14) {
            ProgressView(value: Double(ranked), total: Double(ranking.artist.songs.count))
            Text("\(ranked) of \(ranking.artist.songs.count) ranked")
                .font(.caption.weight(.medium)).monospacedDigit().foregroundStyle(.secondary)
        }
    }

    private func update(_ action: (inout Ranking) -> Void) {
        action(&ranking)
        library.update(ranking)
        feedback += 1
    }
}

// Both modes use the same controls. Only a local round advances immediately.
// Account matchups wait for the server to confirm the pick and return the next pair.
struct ComparisonBoard<Progress: View>: View {
    let artist: Artist
    let target: Song
    let opponent: Song
    var opponentGroup: [Int] = []
    let canUndo: Bool
    let choose: (Ranking.Choice) -> Void
    let undo: () -> Void
    @ViewBuilder let progress: () -> Progress

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 16) {
                    progress()
                    Text("Which one’s better?")
                        .font(.title.bold()).tracking(-0.9)
                    VStack(spacing: 12) {
                        card(target, choice: .challenger, size: proxy.size)
                        card(opponent, choice: .opponent, size: proxy.size)
                    }
                    .overlay {
                        Text("VS").font(.footnote.weight(.black).italic())
                            .frame(width: 42, height: 42)
                            .background(Color.canvas, in: Circle())
                            .overlay(Circle().stroke(.white.opacity(0.16)))
                            .allowsHitTesting(false)
                    }
                    HStack(spacing: 12) {
                        Button {
                            undo()
                        } label: {
                            Label("Undo", systemImage: "arrow.uturn.backward")
                                .frame(maxWidth: .infinity, minHeight: 46)
                        }
                        .disabled(!canUndo)
                        .accessibilityIdentifier("undo")
                        Button {
                            choose(.tie)
                        } label: {
                            Label("Call it a tie", systemImage: "equal")
                                .frame(maxWidth: .infinity, minHeight: 46)
                                .background(Color.surface, in: Capsule())
                        }
                        .accessibilityIdentifier("tie")
                    }
                    .font(.subheadline.weight(.semibold))
                }
                .padding(.horizontal, 18).padding(.vertical, 12)
                .frame(minHeight: proxy.size.height)
            }.scrollBounceBehavior(.basedOnSize)
        }
    }

    private func card(_ song: Song, choice: Ranking.Choice, size: CGSize) -> some View {
        let subtitle: String
        if choice == .opponent, opponentGroup.count > 1 {
            subtitle = opponentGroup.count == 2 ? "Tied with \(artist.songs[opponentGroup[1]].title)"
                : "Tied with \(opponentGroup.count - 1) other songs"
        } else {
            subtitle = song.album == song.title ? "Single" : song.album ?? artist.name
        }
        let side = min(160, max(84, (size.height - 420) / 2))
        let color = choice == .challenger ? Color(hex: artist.color) : Color(red: 0.5, green: 0.62, blue: 0.97)
        return Button {
            choose(choice)
        } label: {
            VStack(spacing: 6) {
                ZStack {
                    Vinyl(color: color)
                        .frame(width: side * 0.94).offset(x: side * 0.30)
                    Sleeve(song: song, color: color)
                        .frame(width: side).shadow(color: .black.opacity(0.32), radius: 9, x: 4, y: 4)
                        .offset(x: -side * 0.18)
                }
                .padding(.bottom, 6)
                Text(song.title).font(.title3.bold()).tracking(-0.5)
                    .lineLimit(2).minimumScaleFactor(0.8)
                Text(subtitle).font(.subheadline)
                    .foregroundStyle(.secondary).lineLimit(1)
            }
            .padding(.vertical, 22).padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: (size.height - 217) / 2)
            .background(
                RadialGradient(colors: [color.opacity(0.30), .white.opacity(0.04)],
                               center: .top, startRadius: 0, endRadius: size.width * 0.76)
            )
            .background(Color.surface)
            .clipShape(RoundedRectangle(cornerRadius: 25))
            .overlay(RoundedRectangle(cornerRadius: 25).stroke(.white.opacity(0.1)))
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier(choice.rawValue)
        .accessibilityLabel("Choose \(song.title)")
        .accessibilityHint(subtitle)
        .buttonStyle(PressChoice())
    }
}

private struct PressChoice: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.975 : 1)
            .brightness(configuration.isPressed ? 0.12 : 0)
            .animation(reduceMotion ? nil : .snappy(duration: 0.16), value: configuration.isPressed)
    }
}
