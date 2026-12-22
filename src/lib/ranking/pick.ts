import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { getDeezerArtist, getDeezerTrack, searchArtists } from "@/lib/deezer";
import { artistListKey, getListInfo, type ListInfo } from "@/lib/lists";
import { ensureSong } from "./candidates";
import { getSongById } from "./queries";

const id = z.number().int().positive();
export const pickSchema = z.object({
  accountId: z.string().nullable(),
  songId: id.nullable(),
  deezerId: id.nullable(),
  destination: z.union([
    z.object({ kind: z.literal("browse"), listKey: z.string() }),
    z.object({ kind: z.literal("overall") }),
    z.object({ kind: z.literal("artist") }),
  ]),
  replaceSessionId: id.optional(),
});

export type SongDestination = z.infer<typeof pickSchema>["destination"];

// The picker sends IDs only. Resolve the artist from the recording, never
// from a client-provided artist name or the last artist the viewer visited.
async function primaryArtistList(song: typeof schema.songs.$inferSelect, artistId?: number) {
  const { artists } = schema;
  if (song.catalogArtistId) {
    const curated = await getListInfo(artistListKey(song.catalogArtistId));
    if (curated.label === song.primaryArtist) return curated;
  }
  if (!artistId && song.deezerTrackId) {
    artistId = (await getDeezerTrack(song.deezerTrackId))?.artistId;
  }
  const known = await db.select().from(artists)
    .where(artistId ? eq(artists.deezerArtistId, artistId) : eq(artists.name, song.primaryArtist))
    .limit(2);
  if (known.length === 1) return getListInfo(artistListKey(known[0].id));
  const artist = artistId
    ? await getDeezerArtist(artistId)
    : (await searchArtists(song.primaryArtist)).find(a => a.name === song.primaryArtist);
  if (!artist) return null;
  const [row] = await db.insert(artists).values({
    deezerArtistId: artist.id, name: artist.name, pictureUrl: artist.picture,
  }).onConflictDoUpdate({
    target: artists.deezerArtistId, set: { name: artist.name },
  }).returning({ id: artists.id });
  return getListInfo(artistListKey(row.id));
}

export async function resolvePick(
  input: z.infer<typeof pickSchema>, current: ListInfo | null,
) {
  const { songId, deezerId, destination } = input;
  const browse = destination.kind === "browse" && current?.kind === "artist" ? current : null;
  if (destination.kind === "browse" && browse?.key !== destination.listKey) return null;
  const live = !songId && deezerId ? await getDeezerTrack(deezerId, browse?.artist) : null;
  const song = songId ? await getSongById(songId) : live && await ensureSong(live);
  if (!song || (deezerId && song.deezerTrackId !== deezerId)) return null;
  if (browse) {
    // A collaboration stays in the catalog being browsed, even if another
    // artist has the first billing on its recording.
    const matches = live || song.catalogArtistId === browse.artist.id ||
      song.primaryArtist === browse.label || song.featuredArtists.includes(browse.label);
    if (!matches && !(song.deezerTrackId && await getDeezerTrack(song.deezerTrackId, browse.artist))) return null;
    return { song, list: browse };
  }
  const list = destination.kind === "overall"
    ? await getListInfo("all")
    : await primaryArtistList(song, live?.artistId);
  return list && { song, list };
}
