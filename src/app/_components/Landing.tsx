import Link from "next/link";
import { getViewer } from "@/lib/session";
import { appleMusicEnabled } from "@/lib/apple/developer";
import { spotifyConfig } from "@/lib/spotify/connection";
import { selectArtistForm } from "@/lib/ranking/actions";
import { getPopularArtists } from "@/lib/popular";
import { SITE_ALTERNATE_NAME, SITE_NAME, SITE_URL } from "@/lib/site";
import { ArtistSearch, PickPending } from "./ArtistPicker";

const STEPS = [
  {
    n: "1",
    title: "Pick an artist",
    body: "Search by name or browse the alphabetical directory. You can start without an account.",
  },
  {
    n: "2",
    title: "Choose between two songs",
    body: "We put two songs head to head. Tap the one you like more, with 30-second previews if you need a reminder.",
  },
  {
    n: "3",
    title: "Get your ranking",
    body: "Each pick slots a song into place. Sign in to save your list, see tiers and album scores, and share your top 10.",
  },
];

// What a first-time visitor sees: pick an artist and the first matchup
// follows immediately — no account needed until they want to keep the list.
export async function Landing() {
  const [artists, viewer] = await Promise.all([getPopularArtists(12), getViewer()]);
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        alternateName: [new URL(SITE_URL).hostname, SITE_ALTERNATE_NAME],
        inLanguage: "en",
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        alternateName: [new URL(SITE_URL).hostname, SITE_ALTERNATE_NAME],
        logo: `${SITE_URL}/apple-icon`,
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        publisher: { "@id": `${SITE_URL}/#organization` },
        applicationCategory: "EntertainmentApplication",
        operatingSystem: "Any",
        description:
          "Rank songs, movies, TV shows and books head to head, create tier lists and find the connections between favorites on a SongRanker taste card.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
    ],
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <section className="flex flex-col gap-5 text-center">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          {SITE_NAME}{" "}
          <span className="mt-2 block text-2xl text-balance sm:text-3xl">
            Rank your favorite songs head to head
          </span>
        </h1>
        <p className="mx-auto max-w-xl text-pretty text-(--muted) sm:text-lg">
          What kind of fan are you? Pick an artist and rank five songs, then sign in
          to see your list and make an artist card. Keep ranking to unlock your{" "}
          <Link href="/taste-cards" prefetch={false} className="text-neutral-200 underline decoration-white/40 underline-offset-4 hover:text-white">
            overall SongRanker taste card
          </Link>.
        </p>
        <div className="mx-auto w-full max-w-md">
          <ArtistSearch />
        </div>
        {viewer && !viewer.isGuest && appleMusicEnabled() && (
          <Link href="/apple-music" prefetch={false} className="self-center rounded-full bg-(--surface-2) px-4 py-3 font-medium hover:text-(--accent-soft)">
            Rank from Apple Music →
          </Link>
        )}
        {viewer && !viewer.isGuest && spotifyConfig(viewer.userId) && (
          <Link href="/spotify" prefetch={false} className="self-center rounded-full bg-(--surface-2) px-4 py-3 font-medium hover:text-(--accent-soft)">
            Arrange a Spotify playlist →
          </Link>
        )}
        <Link
          href="/artists"
          prefetch={false}
          className="self-center font-semibold text-(--accent-soft) hover:underline"
        >
          Browse artists A–Z →
        </Link>
        <p className="text-sm text-neutral-400">
          You can also rank{" "}
          <Link href="/shows" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
            TV shows
          </Link>,{" "}
          <Link href="/movies" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
            movies
          </Link>{" "}
          or{" "}
          <Link href="/books" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
            books
          </Link>
          .
        </p>
      </section>

      {artists.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-(--muted)">
            or start with a favorite
          </h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4">
            {artists.map((a) => (
              <form key={a.deezerId} action={selectArtistForm}>
                <input type="hidden" name="deezerArtistId" value={a.deezerId} />
                <button
                  type="submit"
                  aria-label={`Rank ${a.name} songs`}
                  className="group flex w-full flex-col items-center gap-2 rounded-2xl border border-(--border) bg-(--surface) p-3 transition hover:border-(--accent) hover:bg-(--surface-2) active:scale-[0.98]"
                >
                  <PickPending>
                    {a.picture ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={a.picture}
                        alt={a.name}
                        loading="lazy"
                        className="aspect-square w-full rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex aspect-square w-full items-center justify-center rounded-full bg-(--accent) text-3xl font-bold text-white">
                        {a.name.slice(0, 1)}
                      </span>
                    )}
                  </PickPending>
                  <span className="line-clamp-1 text-sm font-semibold">{a.name}</span>
                </button>
              </form>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-bold tracking-tight">How SongRanker works</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-2xl border border-(--border) bg-(--surface) p-4">
              <div className="font-mono text-sm font-bold text-(--accent-soft)">{s.n}</div>
              <h3 className="mt-1 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-(--muted)">{s.body}</p>
            </li>
          ))}
        </ol>
        <p className="text-sm text-neutral-400">
          Just want one round?{" "}
          {/* Quick Play serves a standalone HTML document outside the React app. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/play" className="font-semibold text-(--accent-soft) hover:underline">Rank five songs in Quick Play</a> without signing in.
        </p>
      </section>

      <section className="rounded-2xl border border-[#ffe681]/20 bg-[#ffe681]/5 p-5 sm:p-6">
        <h2 className="text-xl font-bold tracking-tight text-balance">What connects Eminem, Breaking Bad and Fight Club?</h2>
        <p className="mt-2 text-pretty text-neutral-300">
          Each has an alter ego that starts calling the shots. On SongRanker.com, your profile looks for
          connections like this across the music, movies, TV shows and books you rank highest.
        </p>
        <Link href="/taste-cards" prefetch={false} className="mt-3 inline-block font-semibold text-[#ffe681] hover:underline">
          Try the interactive taste card →
        </Link>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">What can I do with my ranking?</h2>
        <details className="rounded-2xl border border-(--border) p-4">
          <summary className="cursor-pointer font-semibold">Make a song tier list</summary>
          <p className="mt-2 text-sm text-neutral-400">
            Open Your list and choose Tiers to see which songs landed together. Switch to
            Albums to see how the songs you ranked affect each album’s score.
          </p>
        </details>
        <details className="rounded-2xl border border-(--border) p-4">
          <summary className="cursor-pointer font-semibold">Compare my top 10 with a friend</summary>
          <p className="mt-2 text-sm text-neutral-400">
            Sign in and choose Share list to send your top 10. When a friend has ranked the
            same artist, tap their name on your list to see where your picks agree.
          </p>
        </details>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">Popular rankings</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {artists.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/rank/${a.slug}`}
                prefetch={false}
                className="block rounded-full border border-(--border) px-3 py-1.5 text-(--muted) hover:border-(--accent-soft) hover:text-foreground"
              >
                Rank {a.name} songs
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-(--muted)">
          Know the catalog cold? Try the{" "}
          <Link href="/games" className="text-(--accent-soft) hover:underline">
            music games
          </Link>{" "}
          — name a song from a two-second clip.
        </p>
      </section>
    </div>
  );
}
