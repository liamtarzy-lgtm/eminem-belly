import "server-only";
import { and, between, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getDeezerTrack, searchAllTracks } from "@/lib/deezer";
import { ensureSong } from "@/lib/ranking/candidates";
import { durationToleranceMs, recordingScore } from "./match";
import type { AppleTrack } from "./types";

const { songs } = schema;
const fields = {
  id: songs.id, title: songs.title, primaryArtist: songs.primaryArtist, featuredArtists: songs.featuredArtists,
  album: songs.album, durationMs: songs.durationMs, deezerTrackId: songs.deezerTrackId,
  appleMusicTrackId: songs.appleMusicTrackId,
};
type Song = Pick<typeof songs.$inferSelect, keyof typeof fields>;
type Track = NonNullable<Awaited<ReturnType<typeof getDeezerTrack>>>;
type SongPick = { songId: number; deezerId: number | null; title: string; primaryArtist: string };

function pick(song: Song): SongPick {
  return {
    songId: song.id, deezerId: song.deezerTrackId, title: song.title, primaryArtist: song.primaryArtist,
  };
}

function isrc(code?: string) {
  const value = code?.toUpperCase().replace(/[-\s]/g, "");
  return value && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(value) ? value : null;
}

function score(apple: AppleTrack, song: Pick<Song, "title" | "primaryArtist" | "album" | "durationMs" | "featuredArtists">) {
  return recordingScore(apple, { ...song, artist: song.primaryArtist });
}

async function lookupIsrc(code: string): Promise<number | null> {
  try {
    const res = await fetch("https://api.deezer.com/track/isrc:" + code, {
      next: { revalidate: 86400 }, signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.isrc && isrc(data.isrc) !== code) return null;
    return Number.isSafeInteger(data?.id) && data.id > 0 ? data.id : null;
  } catch {
    return null;
  }
}

async function findRecording(apple: AppleTrack, code: string | null) {
  const id = code && await lookupIsrc(code);
  if (id) {
    const track = await getDeezerTrack(id);
    return track && isrc(track.isrc) === code && score(apple, track) !== null ? track : null;
  }

  // A search result alone isn't a recording match. Require duration as
  // well as title and artist, and check the full track before saving it.
  if (!apple.durationMs) return null;
  const results = await searchAllTracks(apple.title + " " + apple.artist).catch(() => []);
  const matches = results.flatMap((song) => {
    const rank = song.durationMs && score(apple, song);
    return rank == null ? [] : [{ id: song.deezerId, rank }];
  }).sort((a, b) => b.rank - a.rank);
  if (!matches.length || matches[0].rank === matches[1]?.rank) return null;
  const track = await getDeezerTrack(matches[0].id);
  if (!track?.durationMs || score(apple, track) === null) return null;
  if (code && track.isrc && isrc(track.isrc) !== code) return null;
  return track;
}

// Share simultaneous inserts in one process. Across instances, recheck
// the Deezer ID under the database write lock before inserting.
const creating = new Map<number, Promise<Song>>();
function storeRecording(track: Track) {
  const pending = creating.get(track.deezerId);
  if (pending) return pending;
  const created = db.transaction(tx => ensureSong(track, tx))
    .finally(() => creating.delete(track.deezerId));
  creating.set(track.deezerId, created);
  return created;
}

// ISRC lookup may return a single or compilation with a different Deezer
// ID than the original album already ranked here. Keep the existing ID.
async function localRecording(track: Track, apple: AppleTrack) {
  const ms = apple.durationMs;
  const rows = await db.select(fields).from(songs).where(or(
    eq(songs.deezerTrackId, track.deezerId),
    and(
      or(eq(songs.title, track.title), sql`${songs.primaryArtist} = ${track.primaryArtist} COLLATE NOCASE`),
      ms ? or(isNull(songs.durationMs), between(songs.durationMs, ms - durationToleranceMs, ms + durationToleranceMs)) : undefined,
    ),
  ));
  const direct = rows.filter(row => row.deezerTrackId === track.deezerId);
  if (direct.length) return direct.length === 1 && score(apple, direct[0]) !== null ? direct[0] : null;
  const same = rows.filter(row => score(apple, row) !== null);
  if (!same.length) return storeRecording(track);
  if (same.length !== 1) return null;
  const [row] = same;
  if (row.deezerTrackId && isrc(track.isrc)) {
    const original = await getDeezerTrack(row.deezerTrackId);
    if (!original || isrc(original.isrc) !== isrc(track.isrc)) return null;
  } else if (!row.durationMs || !apple.durationMs) return null;
  return row;
}

// Accept only a server-verified Apple catalog track. The picker and public
// song catalog get metadata from a local row or a verified Deezer track.
export async function resolveAppleTrack(apple: AppleTrack): Promise<SongPick | null> {
  if (!/^[1-9]\d{0,14}$/.test(apple.id)) return null;
  const appleId = Number(apple.id);
  const code = isrc(apple.isrc);
  // Legacy IDs were populated by an iTunes preview search. Verify metadata
  // even when the numeric ID matches before handing a song to the picker.
  const linked = await db.select(fields).from(songs).where(eq(songs.appleMusicTrackId, appleId));
  const known = linked.filter(row => score(apple, row) !== null);
  if (known.length > 1) return null;
  if (known.length) return pick(known[0]);
  const track = await findRecording(apple, code);
  if (!track) return null;
  const song = await localRecording(track, apple);
  if (!song) return null;
  if (code && code === isrc(track.isrc) && !linked.length && !song.appleMusicTrackId) {
    await db.update(songs).set({ appleMusicTrackId: appleId })
      .where(and(eq(songs.id, song.id), isNull(songs.appleMusicTrackId)));
  }
  return pick(song);
}
