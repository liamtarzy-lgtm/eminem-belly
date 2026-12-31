import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { db, schema } from "@/db";
import { getArtistPreview } from "@/lib/deezer";
import { getArtistDirectory, getPublicArtist } from "@/lib/popular";
import { artistListKey } from "@/lib/lists";
import { selectArtistForm } from "@/lib/ranking/actions";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import { PickPending } from "../../_components/ArtistPicker";
import { FriendsWhoRanked } from "../../_components/FriendsWhoRanked";

// Public "Rank <artist> songs" page: what a search visitor lands on. One
// tap starts the head-to-head ranking for that artist.

async function resolveArtist(slug: string) {
  const artist = await getPublicArtist(slug);
  if (!artist) notFound();
  if (artist.slug !== slug) permanentRedirect(`/rank/${artist.slug}`);
  return artist;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const artist = await resolveArtist(slug);
  const title = `Rank ${artist.name} Songs | ${SITE_NAME}`;
  const description = `Compare ${artist.name} songs head to head, make a tier list and share your personal top 10. Start ranking for free without signing up.`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `/rank/${slug}` },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      url: `/rank/${slug}`,
      images: artist.picture ? [{ url: artist.picture }] : [SITE_OG_IMAGE],
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

async function preview(artist: Awaited<ReturnType<typeof resolveArtist>>) {
  try {
    const tracks = await getArtistPreview(artist.deezerId);
    if (tracks.length) return tracks.map((track) => ({ ...track, id: track.deezerId }));
  } catch {
    // A catalog outage should not remove previously imported songs from the page.
  }
  if (artist.artistId === null) return [];
  return db
    .select({
      id: schema.songs.id,
      title: schema.songs.title,
      primaryArtist: schema.songs.primaryArtist,
      album: schema.songs.album,
      artUrl: schema.songs.artUrl,
    })
    .from(schema.songs)
    .where(and(
      eq(schema.songs.catalogArtistId, artist.artistId),
      eq(schema.songs.primaryArtist, artist.name),
    ))
    .orderBy(schema.songs.id)
    .limit(25)
    .all()
    .catch(() => []);
}

export default async function RankArtistPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const artist = await resolveArtist(slug);

  const [top, { artists }] = await Promise.all([
    preview(artist),
    getArtistDirectory(),
  ]);
  // Link onward through the directory so artists beyond the home page can
  // also be discovered by following ordinary links.
  const position = artists.findIndex((a) => a.slug === slug);
  const others = [...artists.slice(position + 1), ...artists.slice(0, Math.max(0, position))]
    .slice(0, 12);
  const albums = [...new Set(top.flatMap((track) => track.album ? [track.album] : []))].slice(0, 3);

  const songs = {
    "@type": "ItemList",
    name: `${artist.name} songs to rank`,
    url: `${SITE_URL}/rank/${slug}`,
    numberOfItems: top.length,
    itemListElement: top.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "MusicRecording",
        name: t.title,
        byArtist: { "@type": "MusicGroup", name: t.primaryArtist },
        ...(t.album ? { inAlbum: { "@type": "MusicAlbum", name: t.album } } : {}),
      },
    })),
  };

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "Artists", item: `${SITE_URL}/artists` },
          { "@type": "ListItem", position: 3, name: artist.name, item: `${SITE_URL}/rank/${slug}` },
        ],
      },
      ...(top.length ? [songs] : []),
    ],
  };

  const startButton = (label: string) => (
    <form action={selectArtistForm}>
      <input type="hidden" name="deezerArtistId" value={artist.deezerId} />
      <button
        type="submit"
        className="max-w-full rounded-xl bg-(--accent) px-6 py-3 text-base font-semibold text-white transition hover:bg-(--accent-soft) active:scale-[0.98]"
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

      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 text-sm text-neutral-400">
        <Link href="/" prefetch={false} className="hover:text-foreground">{SITE_NAME}</Link>
        <span aria-hidden>/</span>
        <Link href="/artists" prefetch={false} className="hover:text-foreground">Artists</Link>
        <span aria-hidden>/</span>
        <span aria-current="page" className="text-foreground">{artist.name}</span>
      </nav>

      <header className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
        {artist.picture && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={artist.picture}
            alt={artist.name}
            className="h-32 w-32 shrink-0 rounded-full object-cover sm:h-40 sm:w-40"
          />
        )}
        <div className="flex min-w-0 flex-col items-center gap-3 wrap-anywhere sm:items-start">
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Rank {artist.name}&apos;s songs
          </h1>
          <p className="max-w-md text-pretty text-(--muted)">
            {top.length > 1 && <>Would you put “{top[0].title}” above “{top[1].title}”? </>}
            Choose between two songs at a time to build your own {artist.name} top 10.
          </p>
          {startButton(`Start ranking ${artist.name} →`)}
          {artist.artistId !== null && (
            <FriendsWhoRanked list={artistListKey(artist.artistId)} label={artist.name} />
          )}
        </div>
      </header>

      {top.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold tracking-tight">
            {artist.name} songs to rank
          </h2>
          <p className="text-sm text-(--muted)">
            {albums.length > 1 && <>Explore songs from {new Intl.ListFormat("en").format(albums)}. </>}
            Your picks decide the final order.
          </p>
          <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {top.map((t, i) => (
              <li
                key={t.id}
                className="flex min-w-0 items-center gap-3 rounded-xl bg-(--surface) p-2.5"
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
          Pick a winner or call a tie. You can preview a song or swap it for another
          if you don’t know it. Start without an account, then sign in to save your
          {" "}{artist.name} ranking, see your tier list and share your top 10 with friends.
          {" "}See how your music, movies and TV shows come together on your{" "}
          <Link href="/taste-cards" className="text-(--accent-soft) hover:underline" prefetch={false}>
            overall SongRanker taste card
          </Link>.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">Rank another artist</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {others.map((o) => (
            <li key={o.slug}>
              <Link
                href={`/rank/${o.slug}`}
                prefetch={false}
                className="block rounded-full border border-(--border) px-3 py-1.5 text-(--muted) hover:border-(--accent-soft) hover:text-foreground"
              >
                Rank {o.name} songs
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/artists"
              prefetch={false}
              className="block rounded-full border border-(--border) px-3 py-1.5 text-(--accent-soft) hover:border-(--accent-soft)"
            >
              Browse artists A–Z →
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
