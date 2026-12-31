import SwiftUI

extension Color {
    static let canvas = Color(white: 0.04)
    static let surface = Color(white: 0.105)
    static let coral = Color(red: 1, green: 0.35, blue: 0.35)

    init(hex: String) {
        let rgb = Int(hex.dropFirst(), radix: 16) ?? 0xff5959
        self.init(red: Double(rgb >> 16 & 255) / 255,
                  green: Double(rgb >> 8 & 255) / 255,
                  blue: Double(rgb & 255) / 255)
    }
}

struct Wordmark: View {
    var body: some View {
        HStack(spacing: 0) {
            Image(systemName: "waveform")
                .foregroundStyle(Color.coral)
                .padding(.trailing, 7)
            Text("Song")
            Text("Ranker").foregroundStyle(Color.coral)
        }
        .font(.title3.weight(.heavy))
        .tracking(-0.7)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("SongRanker")
    }
}

struct Vinyl: View {
    let color: Color

    var body: some View {
        ZStack {
            Circle().fill(AngularGradient(
                colors: [0.05, 0.27, 0.08, 0.03, 0.18, 0.04, 0.3, 0.05].map { Color(white: $0) },
                center: .center
            ))
            ForEach(0..<11, id: \.self) { index in
                Circle().stroke(.white.opacity(index % 3 == 0 ? 0.13 : 0.06), lineWidth: 0.8)
                    .scaleEffect(0.98 - 0.05 * Double(index))
            }
            Circle().fill(color.gradient).scaleEffect(0.4)
            Circle().fill(.black).scaleEffect(0.065)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct Portrait: View {
    let artist: Artist

    private var url: URL? {
        // The catalog profile for this artist is an empty black square.
        if artist.id == 230 { return artist.songs.first?.artURL }
        return URL(string: "https://api.deezer.com/artist/\(artist.id)/image?size=medium")
    }

    var body: some View {
        Color.surface.aspectRatio(1, contentMode: .fit)
            .overlay {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        ZStack {
                            Vinyl(color: Color(hex: artist.color))
                            Text(String(artist.name.prefix(1)))
                                .font(.title3.bold()).foregroundStyle(.white)
                                .padding(5).background(Color(hex: artist.color), in: Circle())
                        }
                    }
                }
            }
            .clipShape(Circle())
            .overlay(Circle().stroke(.white.opacity(0.12), lineWidth: 1))
            .accessibilityHidden(true)
    }
}

struct Sleeve: View {
    let song: Song
    let color: Color

    var body: some View {
        Rectangle().fill(color.gradient).aspectRatio(1, contentMode: .fit)
            .overlay {
                AsyncImage(url: song.artURL) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        Vinyl(color: color).padding(5)
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(.white.opacity(0.13)))
            .accessibilityHidden(true)
    }
}
