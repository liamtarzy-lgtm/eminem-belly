import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getTopTracks } from "@/lib/deezer";
import type { ListInfo } from "@/lib/lists";
import {
  getCatalogForDistractors,
  getGameSongs,
  type CatalogEntry,
  type GameSong,
} from "./queries";

// Guess the Song for whichever list is selected:
//  - Eminem (curated): hand-validated rap windows, as before.
//  - Any other artist: their ~100 most popular tracks from Deezer, each
//    round a random 2s window of the 30s preview.
//  - All: songs you've ranked in any list.

// Previews are 30s; skip the very start (often silence/intro) and the end.
const WINDOWS = [5, 9, 13, 17, 21, 24].map((start) => ({ start, end: start + 2 }));

function yearOf(date: string | null | undefined): number | null {
  const m = date?.match(/^(\d{4})/);
  return m ? Number(m[1]) : null;
}

export async function getGameDataFor(
  list: ListInfo,
  userId: string,
): Promise<{ pool: GameSong[]; catalog: CatalogEntry[] }> {
  if (list.kind === "artist" && list.curated) {
    const [pool, catalog] = await Promise.all([getGameSongs(), getCatalogForDistractors()]);
    return { pool, catalog };
  }

  if (list.kind === "artist") {
    const top = await getTopTracks(list.artist.deezerArtistId).catch(() => []);
    const entries = top.filter(t => !t.manualOnly).map((t) => ({
      id: t.deezerId,
      title: t.title.replace(/\s*[([](feat\.?|ft\.?|with)[^)\]]*[)\]]/i, "").trim(),
      album: t.album,
      year: yearOf(t.releaseDate),
      eminemRole: "primary" as const,
    }));
    const pool: GameSong[] = entries.slice(0, 60).map((e) => ({
      ...e,
      segments: WINDOWS,
      audioPath: `/api/preview/deezer/${e.id}`,
    }));
    return { pool, catalog: entries };
  }

  // All: everything you've ranked anywhere (with a Deezer preview).
  const rows = await db
    .selectDistinct({ song: schema.songs })
    .from(schema.rankings)
    .innerJoin(schema.songs, eq(schema.songs.id, schema.rankings.songId))
    .where(
      and(
        eq(schema.rankings.userId, userId),
        sql`${schema.rankings.listKey} != 'all'`,
        isNotNull(schema.songs.deezerTrackId),
      ),
    )
    .all();
  const entries = rows.map(({ song }) => ({
    id: song.id,
    title: song.title,
    album: song.album,
    year: yearOf(song.releaseDate),
    eminemRole: "primary" as const,
  }));
  return {
    pool: entries.map((e) => ({ ...e, segments: WINDOWS, audioPath: `/api/preview/${e.id}` })),
    catalog: entries,
  };
}
