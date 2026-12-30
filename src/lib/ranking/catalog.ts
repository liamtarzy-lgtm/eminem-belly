import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isLeadCredit } from "@/lib/artist-catalog";
import { getFullCatalog, searchAllTracks, searchArtistTracks } from "@/lib/deezer";
import type { ListInfo } from "@/lib/lists";
import { getRanking, searchCatalog, withDisplayRanks } from "./queries";

// Use the same identifiers for search hits, the browser and personal ranks.
// Keep the catalog independent of the viewer so picking a song doesn't
// require downloading that artist's artwork and metadata again.
export async function getSongOptions(list: ListInfo, query?: string) {
  if (list.kind === "artist" && list.curated) {
    const s = schema.songs;
    const songs = query !== undefined
      ? await searchCatalog(query, list.artist.id)
      : await db.select({
          id: s.id, title: s.title, primaryArtist: s.primaryArtist, album: s.album,
          artUrl: s.artUrl, eminemRole: s.eminemRole,
          previewUrl: s.previewUrl, deezerTrackId: s.deezerTrackId,
        }).from(s).where(eq(s.catalogArtistId, list.artist.id))
          .orderBy(desc(eq(s.eminemRole, "primary")), asc(s.title));
    if (songs.length || !query || query.trim().length < 3) return songs.map((song) => ({
      key: `s${song.id}`,
      songId: song.id,
      deezerId: song.deezerTrackId,
      title: song.title,
      primaryArtist: song.primaryArtist,
      album: song.album,
      artUrl: song.artUrl,
      isFeature: song.eminemRole === "feature",
      hasPreview: !!(song.previewUrl || song.deezerTrackId),
    }));
  }

  const tracks = list.kind === "all"
    ? await searchAllTracks(query ?? "")
    : query === undefined
      ? await getFullCatalog(list.artist.deezerArtistId, list.artist.name)
      : await searchArtistTracks(list.artist.deezerArtistId, list.artist.name, query, !list.curated);
  return tracks.map((song) => ({
    key: `d${song.deezerId}`,
    songId: null,
    deezerId: song.deezerId,
    ...(song.otherLeadIds?.length ? { otherLeadIds: song.otherLeadIds } : {}),
    title: song.title,
    primaryArtist: song.primaryArtist,
    album: song.album,
    artUrl: song.artUrl,
    isFeature: list.kind === "artist" && !isLeadCredit(list.artist.deezerArtistId, song.primaryArtistId),
    hasPreview: true,
  }));
}

export async function getSongRanks(userId: string, list: ListInfo, includeStoredIds = false) {
  const ranking = withDisplayRanks(await getRanking(userId, list.key));
  // Guests can identify songs they've already placed without downloading
  // an ordered list through the catalog or the search results.
  const guest = userId.startsWith("guest_");
  if (guest) ranking.sort((a, b) => a.song.id - b.song.id);
  const ranks: Record<string, { rank: number | null; songId: number }> = {};
  const curated = list.kind === "artist" && list.curated;
  for (const { song, displayRank } of ranking) {
    const value = { rank: guest ? null : displayRank, songId: song.id };
    if (curated || includeStoredIds) ranks[`s${song.id}`] = value;
    // Deep search can surface a credited track outside a curated catalog.
    if (song.deezerTrackId && (!curated || song.catalogArtistId === null)) {
      ranks[`d${song.deezerTrackId}`] = value;
    }
  }
  return ranks;
}

export type SongOption = Awaited<ReturnType<typeof getSongOptions>>[number];
export type SongRanks = Awaited<ReturnType<typeof getSongRanks>>;
