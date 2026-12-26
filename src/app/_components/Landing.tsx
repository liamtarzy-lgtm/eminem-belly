import Link from "next/link";
import { selectArtistForm } from "@/lib/ranking/actions";
import { getPopularArtists } from "@/lib/popular";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { ArtistSearch, PickPending } from "./ArtistPicker";

const STEPS = [
  {
    n: "1",
    title: "Pick an artist",
    body: "Anyone with songs on streaming — search for them or tap a favorite below.",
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
  const artists = await getPopularArtists(12);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: "MusicApplication",
    operatingSystem: "Any",
    description:
      "Rank any artist's songs by choosing between two at a time, then share your top 10 and tier list.",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <section className="flex flex-col gap-5 text-center">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          Rank your favorite artist&apos;s songs
        </h1>
        <p className="mx-auto max-w-xl text-(--muted) sm:text-lg">
          Pick an artist. We show you two songs at a time and you choose the
          better one. A few picks later you have your definitive ranking.
        </p>
        <div className="mx-auto w-full max-w-md">
          <ArtistSearch />
        </div>
        <p className="text-sm text-neutral-400">
          You can also rank{" "}
          <Link href="/shows" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
            TV shows
          </Link>{" "}
          or{" "}
          <Link href="/movies" prefetch={false} className="font-semibold text-(--accent-soft) hover:underline">
            movies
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
        <h2 className="text-xl font-bold tracking-tight">How Song Ranker works</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-2xl border border-(--border) bg-(--surface) p-4">
              <div className="font-mono text-sm font-bold text-(--accent-soft)">{s.n}</div>
              <h3 className="mt-1 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-(--muted)">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">Popular rankings</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {artists.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/rank/${a.slug}`}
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
