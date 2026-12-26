import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "@/db";
import { findArtistBySlug, getChartArtists } from "@/lib/deezer";
import { featuredArtists } from "@/lib/featured-artists";
import { slugify } from "@/lib/site";

export type PopularArtist = {
  deezerId: number;
  name: string;
  picture: string | null;
  slug: string;
  artistId: number | null;
  rankers: number;
};

type RankedArtist = Omit<PopularArtist, "slug">;

function catalogArtist({ id, name }: { id: number; name: string }): RankedArtist {
  return {
    deezerId: id, name, artistId: null, rankers: 0,
    picture: `https://api.deezer.com/artist/${id}/image?size=big`,
  };
}

// A known artist takes priority so its ranking, friend links and URL agree.
// Keep published pages available when the chart rotates or is unavailable.
export function mergeArtists(
  ranked: RankedArtist[],
  featured: typeof featuredArtists = featuredArtists,
): PopularArtist[] {
  const artists: PopularArtist[] = [];
  const slugs = new Set<string>();
  const ids = new Set<number>();
  for (const artist of [...ranked, ...featured.map(catalogArtist)]) {
    const slug = slugify(artist.name);
    if (!slug || slugs.has(slug) || ids.has(artist.deezerId)) continue;
    slugs.add(slug);
    ids.add(artist.deezerId);
    artists.push({ ...artist, slug });
  }
  return artists;
}

export const getArtistDirectory = cache(async () => {
  return db
    .select({
      artistId: schema.artists.id,
      deezerId: schema.artists.deezerArtistId,
      name: schema.artists.name,
      picture: schema.artists.pictureUrl,
      rankers: sql<number>`count(${schema.userArtists.userId})`,
    })
    .from(schema.artists)
    .innerJoin(schema.userArtists, eq(schema.userArtists.artistId, schema.artists.id))
    .groupBy(schema.artists.id)
    .orderBy(desc(sql`count(${schema.userArtists.userId})`), schema.artists.id)
    .all()
    .then((rows) => ({ artists: mergeArtists(rows), failed: false }))
    .catch(() => ({ artists: mergeArtists([]), failed: true }));
});

export const getPublicArtist = cache(async (slug: string) => {
  const { artists, failed } = await getArtistDirectory();
  const listed = artists.find((a) => a.slug === slug);
  if (listed) return listed;
  // A deep link may predate the directory. Reading it never creates a ranking.
  const found = await findArtistBySlug(slug);
  if (!found) {
    if (failed) throw new Error("Artist directory unavailable");
    return null;
  }
  return artists.find((a) => a.deezerId === found.id) ??
    { ...catalogArtist(found), slug, picture: found.picture };
});

export async function getPopularArtists(limit = 12): Promise<PopularArtist[]> {
  const [{ artists }, chart] = await Promise.all([
    getArtistDirectory(),
    getChartArtists(100).catch(() => []),
  ]);
  const positions = new Map(chart.map((artist, i) => [artist.id, i]));
  return [...artists].sort((a, b) => b.rankers - a.rankers ||
    (positions.get(a.deezerId) ?? chart.length) -
    (positions.get(b.deezerId) ?? chart.length))
    .slice(0, limit)
    .map((a) => ({ ...a, picture: chart.find((c) => c.id === a.deezerId)?.picture ?? a.picture }));
}
