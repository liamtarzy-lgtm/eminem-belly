import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getChartArtists } from "@/lib/deezer";
import { slugify } from "@/lib/site";

export type PopularArtist = {
  deezerId: number;
  name: string;
  picture: string | null;
  slug: string;
};

/**
 * Artists to lead with: the ones people here rank most, topped up with
 * whoever is charting. Each has a public /rank/<slug> page.
 */
export async function getPopularArtists(limit = 12): Promise<PopularArtist[]> {
  const [ranked, chart] = await Promise.all([
    db
      .select({
        deezerId: schema.artists.deezerArtistId,
        name: schema.artists.name,
        picture: schema.artists.pictureUrl,
        fans: sql<number>`count(${schema.userArtists.userId})`,
      })
      .from(schema.artists)
      .leftJoin(schema.userArtists, eq(schema.userArtists.artistId, schema.artists.id))
      .groupBy(schema.artists.id)
      .orderBy(desc(sql`count(${schema.userArtists.userId})`), schema.artists.id)
      .limit(limit)
      .all()
      .catch(() => []),
    getChartArtists(limit * 2).catch(() => []),
  ]);
  const out: PopularArtist[] = [];
  const seen = new Set<string>();
  for (const a of [
    ...ranked,
    ...chart.map((c) => ({ deezerId: c.id, name: c.name, picture: c.picture })),
  ]) {
    const slug = slugify(a.name);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({ deezerId: a.deezerId, name: a.name, picture: a.picture, slug });
    if (out.length >= limit) break;
  }
  return out;
}
