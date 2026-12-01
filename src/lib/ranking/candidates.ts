import "server-only";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  getFullCatalog,
  getTopTracks,
  warmFullCatalog,
  type CatalogTrack,
} from "@/lib/deezer";
import type { ListInfo } from "@/lib/lists";
import {
  getAllListRecommendation,
  getCuratedRecommendation,
  getRankedDeezerIds,
} from "./queries";

type Song = typeof schema.songs.$inferSelect;

/**
 * A live Deezer track becomes a songs row only when it's about to be ranked
 * (it's the target of a comparison). Reuses an existing row with the same
 * Deezer id — e.g. a Drake ft. Eminem song already in the curated catalog.
 */
export async function ensureSong(t: CatalogTrack): Promise<Song> {
  const existing = await db
    .select()
    .from(schema.songs)
    .where(eq(schema.songs.deezerTrackId, t.deezerId))
    .get();
  if (existing) {
    // Rows cached before a song was traced back to its original album still
    // carry the compilation's name/art — refresh them. Hand-curated catalog
    // rows are left alone.
    if (
      existing.catalogArtistId === null &&
      t.album &&
      (existing.album !== t.album || existing.artUrl !== t.artUrl)
    ) {
      const patch = { album: t.album, artUrl: t.artUrl, releaseDate: t.releaseDate };
      await db.update(schema.songs).set(patch).where(eq(schema.songs.id, existing.id)).run();
      return { ...existing, ...patch };
    }
    return existing;
  }
  const [row] = await db
    .insert(schema.songs)
    .values({
      title: t.title,
      primaryArtist: t.primaryArtist,
      featuredArtists: t.featuredArtists,
      album: t.album,
      releaseDate: t.releaseDate,
      artUrl: t.artUrl,
      deezerTrackId: t.deezerId,
      durationMs: t.durationMs,
      eminemRole: t.primaryArtist.toLowerCase() === "eminem" ? "primary" : "feature",
      catalogArtistId: null,
    })
    .returning()
    .all();
  return row;
}

/**
 * Unranked tracks for an artist list, most popular first. Uses the fast
 * top-100 list until it's exhausted, then the full discography (and warms
 * the full catalog in the background meanwhile so it's ready).
 */
async function liveQueue(
  userId: string,
  list: Extract<ListInfo, { kind: "artist" }>,
  excludeDeezerIds: number[],
): Promise<CatalogTrack[]> {
  const { deezerArtistId, name } = list.artist;
  const [top, ranked] = await Promise.all([
    getTopTracks(deezerArtistId).catch(() => [] as CatalogTrack[]),
    getRankedDeezerIds(userId, list.key),
  ]);
  const skip = new Set([...ranked, ...excludeDeezerIds]);
  const fromTop = top.filter((t) => !skip.has(t.deezerId));
  if (fromTop.length >= 6) {
    after(() => warmFullCatalog(deezerArtistId, name));
    return fromTop;
  }
  let full: CatalogTrack[];
  try {
    full = await getFullCatalog(deezerArtistId, name);
  } catch (e) {
    // Couldn't build the discography. If the top list also failed we can't
    // tell "nothing left" from "Deezer unreachable" — surface the error.
    if (top.length === 0) throw e;
    return fromTop;
  }
  const seen = new Set(fromTop.map((t) => t.deezerId));
  return [...fromTop, ...full.filter((t) => !skip.has(t.deezerId) && !seen.has(t.deezerId))];
}

/** Next song to place in this list, or null when there's nothing left. */
export async function nextCandidate(
  userId: string,
  list: ListInfo,
  exclude: Song[] = [],
): Promise<Song | null> {
  const excludeIds = exclude.map((s) => s.id);
  if (list.kind === "all") {
    return (await getAllListRecommendation(userId, excludeIds)) ?? null;
  }
  if (list.curated) {
    return (
      (await getCuratedRecommendation(userId, list.key, list.artist.id, excludeIds)) ??
      null
    );
  }
  const queue = await liveQueue(
    userId,
    list,
    exclude.map((s) => s.deezerTrackId).filter((x): x is number => x !== null),
  );
  if (queue.length === 0) return null;
  // Pick among the few most popular remaining so it's familiar-first but
  // not the same order for everyone.
  const pick = queue[Math.floor(Math.random() * Math.min(5, queue.length))];
  return ensureSong(pick);
}

/** Art for the next few songs, so the browser can preload them. */
export async function upcomingArt(
  userId: string,
  list: ListInfo,
  exclude: Song[],
  n = 6,
): Promise<string[]> {
  if (list.kind !== "artist" || list.curated) return [];
  const queue = await liveQueue(
    userId,
    list,
    exclude.map((s) => s.deezerTrackId).filter((x): x is number => x !== null),
  ).catch(() => [] as CatalogTrack[]);
  return queue
    .slice(0, n)
    .map((t) => t.artUrl)
    .filter((u): u is string => !!u);
}
