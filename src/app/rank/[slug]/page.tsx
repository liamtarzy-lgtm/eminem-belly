import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { findArtistBySlug, getTopTracks, type CatalogTrack } from "@/lib/deezer";
import { artistListKey } from "@/lib/lists";
import { getPopularArtists } from "@/lib/popular";
import { selectArtistForm } from "@/lib/ranking/actions";
import { SITE_URL, slugify } from "@/lib/site";
import { FriendsWhoRanked } from "../../_components/FriendsWhoRanked";
import { PickPending } from "../../_components/ArtistPicker";

// Public "Rank <artist> songs" page: what a search visitor lands on. One
// tap starts the head-to-head ranking for that artist.

type PageArtist = { artistId?: number; deezerId: number; name: string; picture: string | null };

const resolveArtist = cache(async (slug: string): Promise<PageArtist | null> => {
  // Artists people already rank here resolve without a Deezer search.
  const known = await db
    .select({
      artistId: schema.artists.id,
      deezerId: schema.artists.deezerArtistId,
      name: schema.artists.name,
      picture: schema.artists.pictureUrl,
    })
    .from(schema.artists)
    .all()
    .catch(() => []);
  const local = known.find((a) => slugify(a.name) === slug);
  if (local) return local;
  const found = await findArtistBySlug(slug);
  return found ? { deezerId: found.id, name: found.name, picture: found.picture } : null;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const artist = await resolveArtist(slug);
  if (!artist) return { title: "Artist not found", robots: { index: false } };
  const title = `Rank ${artist.name} Songs — ${artist.name} Song Ranker`;
  const description = `Rank every ${artist.name} song by choosing between two at a time. Build your personal ${artist.name} top 10, tier list and album ranking, then share it. Free, no sign-up to start.`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `/rank/${slug}` },
    openGraph: {
      title,
      description,
      url: `/rank/${slug}`,
      images: artist.picture ? [{ url: artist.picture }] : undefined,
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

function albumsOf(tracks: CatalogTrack[]): string[] {
  const seen = new Set<string>();
  for (const t of tracks) if (t.album) seen.add(t.album);
  return [...seen];
}

export default async function RankArtistPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const artist = await resolveArtist(slug);
  if (!artist) notFound();

  const [tracks, others] = await Promise.all([
    getTopTracks(artist.deezerId).catch(() => [] as CatalogTrack[]),
    getPopularArtists(13),
  ]);
  const top = tracks.filter((t) => t.primaryArtist === artist.name).slice(0, 25);
  const albums = albumsOf(top).slice(0, 8);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Most popular ${artist.name} songs`,
    url: `${SITE_URL}/rank/${slug}`,
    numberOfItems: top.length,
    itemListElement: top.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "MusicRecording",
        name: t.title,
        byArtist: { "@type": "MusicGroup", name: artist.name },
        ...(t.album ? { inAlbum: { "@type": "MusicAlbum", name: t.album } } : {}),
      },
    })),
  };

  const startButton = (label: string) => (
    <form action={selectArtistForm}>
      <input type="hidden" name="deezerArtistId" value={artist.deezerId} />
      <button
        type="submit"
        className="rounded-xl bg-(--accent) px-6 py-3 text-base font-semibold text-white transition hover:bg-(--accent-soft) active:scale-[0.98]"
      >
        <PickPending>{label}</PickPending>
      </button>
    </form>
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-8 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <header className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
        {artist.picture && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={artist.picture}
            alt={artist.name}
            className="h-32 w-32 shrink-0 rounded-full object-cover sm:h-40 sm:w-40"
          />
        )}
        <div className="flex flex-col items-center gap-3 sm:items-start">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
            song ranker
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Rank {artist.name}&apos;s songs
          </h1>
          <p className="max-w-md text-(--muted)">
            Two {artist.name} songs at a time — pick the better one. A few minutes of
            picks gives you a personal ranking of the whole catalog.
          </p>
          {startButton(`Start ranking ${artist.name} →`)}
          {artist.artistId != null && (
            <FriendsWhoRanked list={artistListKey(artist.artistId)} label={artist.name} />
          )}
        </div>
      </header>

      {top.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold tracking-tight">
            {`The ${artist.name} songs you'll rank`}
          </h2>
          <p className="text-sm text-(--muted)">
            You start with the most played songs
            {albums.length > 1 && (
              <>
                {" "}
                from albums like {albums.slice(0, 3).join(", ")}
              </>
            )}
            , then work through the deep cuts. Each song appears once, under the album it
            first came out on.
          </p>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {top.map((t, i) => (
              <li
                key={t.deezerId}
                className="flex items-center gap-3 rounded-xl bg-(--surface) p-2.5"
              >
                <span className="w-6 shrink-0 text-right font-mono text-sm text-(--muted)">
                  {i + 1}
                </span>
                {t.artUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={t.artUrl}
                    alt=""
                    loading="lazy"
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span className="h-10 w-10 shrink-0 rounded-lg bg-(--surface-2)" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{t.title}</span>
                  {t.album && (
                    <span className="block truncate text-xs text-(--muted)">{t.album}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-2 self-center">{startButton("Rank these songs →")}</div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">How it works</h2>
        <p className="text-sm text-(--muted)">
          Song Ranker never asks you to drag fifty songs into order. It shows two songs,
          you pick one, and it uses each answer to place a song exactly where it belongs
          in your list. You can call a tie, swap out a song you don&apos;t know, or play a
          30-second preview before deciding. Start without an account; sign in when you
          want to save your {artist.name} ranking, see your tier list and share your top
          10.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">Rank another artist</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {others
            .filter((o) => o.slug !== slug)
            .slice(0, 12)
            .map((o) => (
              <li key={o.slug}>
                <Link
                  href={`/rank/${o.slug}`}
                  className="block rounded-full border border-(--border) px-3 py-1.5 text-(--muted) hover:border-(--accent-soft) hover:text-foreground"
                >
                  Rank {o.name} songs
                </Link>
              </li>
            ))}
          <li>
            <Link
              href="/"
              className="block rounded-full border border-(--border) px-3 py-1.5 text-(--accent-soft) hover:border-(--accent-soft)"
            >
              Search any artist →
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
