import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { artistListKey } from "@/lib/lists";
import { getSongById } from "./queries";

// Opening a share, including a link preview, must never create an artist,
// start a list, or depend on the viewer's current list cookie. Only use an
// unambiguous local match. The picker verifies the recording on submission.
export async function getSongLink(songId: number) {
  if (!Number.isSafeInteger(songId) || songId <= 0) return null;
  const song = await getSongById(songId);
  if (!song) return null;

  const { artists } = schema;
  const matches = await db.select({ id: artists.id, name: artists.name })
    .from(artists).where(eq(artists.name, song.primaryArtist)).limit(2);
  // A curated catalog can contain features credited to another artist.
  const known = matches.length === 1 ? matches[0] : matches.find(a => a.id === song.catalogArtistId);
  return {
    song,
    artist: known ? { key: artistListKey(known.id), name: known.name } : null,
  };
}
