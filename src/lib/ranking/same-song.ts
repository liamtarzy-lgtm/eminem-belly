import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";

type Titled = { title: string; primaryArtist: string };

const FEATURE = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/g;
const EDITION = "(?:explicit|clean)(?: version)?|(?:album|single|original) version|(?:\\d{4} )?remaster(?:ed)?(?: \\d{4})?(?: version)?";
const EDITIONS = new RegExp(`\\s*[([](?:${EDITION})[)\\]]|\\s+-\\s+(?:${EDITION})$`, "g");

function letters(text: string) {
  const plain = text.replace(/[‘’'`´]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return plain || text.trim();
}

function fold(text: string) {
  return text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}

/**
 * Deezer gives a single and its album track different ids, and either one
 * can be in the catalog on a given day. This identifies the song across
 * them. Remixes, live takes and re-recordings remain songs of their own.
 */
export function recordingKey({ title, primaryArtist }: Titled): string {
  const name = fold(title).replace(FEATURE, "").replace(EDITIONS, "");
  return `${letters(name)}|${letters(fold(primaryArtist))}`;
}

export function isSameSong(a: Titled, b: Titled): boolean {
  return recordingKey(a) === recordingKey(b);
}

/** The songs in a list, in order, with just enough to recognize each one. */
export function getListSongs(userId: string, listKey: ListKey) {
  const { rankings, songs } = schema;
  return db
    .select({
      id: songs.id,
      deezerTrackId: songs.deezerTrackId,
      title: songs.title,
      primaryArtist: songs.primaryArtist,
      position: rankings.position,
    })
    .from(rankings)
    .innerJoin(songs, eq(songs.id, rankings.songId))
    .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey)))
    .orderBy(asc(rankings.position));
}

/** Prefer the exact row, then the same song stored under another id. */
export function findSameSong<T extends Titled & { id: number }>(
  songs: T[], song: Titled & { id: number },
): T | undefined {
  return songs.find((s) => s.id === song.id) ?? songs.find((s) => isSameSong(s, song));
}
