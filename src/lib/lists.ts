import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

// A ranking list is either one artist's list ("a:<artists.id>") or the
// cross-artist "all" list. The current list lives in a cookie so every
// server component and action agrees on it without threading it through
// URLs.

export type ListKey = `a:${number}` | "all";
export const ALL_LIST: ListKey = "all";
export const LIST_COOKIE = "list";
export const listCookieOptions = { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" } as const;

export const EMINEM_DEEZER_ID = 13;

export type ListInfo =
  | { key: "all"; kind: "all"; label: string }
  | {
      key: ListKey;
      kind: "artist";
      label: string;
      artist: typeof schema.artists.$inferSelect;
      /** true for hand-curated catalogs (Eminem) stored in the songs table */
      curated: boolean;
    };

export function artistListKey(artistId: number): ListKey {
  return `a:${artistId}`;
}

export function parseListKey(raw: string | undefined | null): ListKey | null {
  if (raw === "all") return "all";
  const m = raw?.match(/^a:(\d+)$/);
  return m ? (`a:${Number(m[1])}` as ListKey) : null;
}

export function artistIdOf(key: ListKey): number | null {
  return key === "all" ? null : Number(key.slice(2));
}

let eminemIdMemo: number | null = null;
export async function getEminemArtistId(): Promise<number> {
  if (eminemIdMemo !== null) return eminemIdMemo;
  const row = await db
    .select({ id: schema.artists.id })
    .from(schema.artists)
    .where(eq(schema.artists.deezerArtistId, EMINEM_DEEZER_ID))
    .get();
  if (!row) throw new Error("Eminem artist row missing — run migrate-multi-artist");
  eminemIdMemo = row.id;
  return row.id;
}

export async function getEminemListKey(): Promise<ListKey> {
  return artistListKey(await getEminemArtistId());
}

/** Current list from the cookie; defaults to Eminem. */
export async function getCurrentListKey(): Promise<ListKey> {
  const jar = await cookies();
  return parseListKey(jar.get(LIST_COOKIE)?.value) ?? (await getEminemListKey());
}

export async function getListInfo(key: ListKey): Promise<ListInfo> {
  if (key === "all") return { key, kind: "all", label: "All songs" };
  const id = artistIdOf(key)!;
  const artist = await db
    .select()
    .from(schema.artists)
    .where(eq(schema.artists.id, id))
    .get();
  if (!artist) {
    // Stale cookie pointing at a missing artist — fall back to Eminem.
    return getListInfo(await getEminemListKey());
  }
  return {
    key,
    kind: "artist",
    label: artist.name,
    artist,
    curated: artist.deezerArtistId === EMINEM_DEEZER_ID,
  };
}

export async function getCurrentList(): Promise<ListInfo> {
  return getListInfo(await getCurrentListKey());
}

// Older share links omit the artist. They always mean Eminem, regardless
// of which artist the visitor last selected in their own list switcher.
export async function getSharedMusicList(raw: unknown): Promise<ListInfo> {
  const key = typeof raw === "string" ? parseListKey(raw) : null;
  return getListInfo(key ?? (await getEminemListKey()));
}

/** Artists this user has picked, oldest first (Eminem first for existing users). */
export const getUserArtists = cache(async (userId: string) => {
  return db
    .select({ artist: schema.artists })
    .from(schema.userArtists)
    .innerJoin(schema.artists, eq(schema.artists.id, schema.userArtists.artistId))
    .where(eq(schema.userArtists.userId, userId))
    .orderBy(asc(schema.userArtists.createdAt))
    .all()
    .then((rows) => rows.map((r) => r.artist));
});

// A TV or movie pick creates a viewer without choosing a music list.
// Wait for an explicit selection before starting a default song matchup.
export const hasMusicList = cache(async (userId: string) => {
  if (parseListKey((await cookies()).get(LIST_COOKIE)?.value)) return true;
  if ((await getUserArtists(userId)).length) return true;
  return !!(await db
    .select({ key: schema.rankings.listKey })
    .from(schema.rankings)
    .where(eq(schema.rankings.userId, userId))
    .limit(1)
    .get());
});
