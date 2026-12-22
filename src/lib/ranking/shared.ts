import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getListInfo, parseListKey } from "@/lib/lists";
import type { Viewer } from "@/lib/session";
import { getActiveSession, getRankingForSong } from "./queries";

export type SharedSongRequest = {
  accountId: string | null;
  ownerId: string;
  listKey: string;
  songId: number;
  replaceSessionId?: number;
};

// Resolve the song against the shared list, independently of the viewer's
// current artist cookie. Only the viewer's own list can be changed.
export async function resolveSharedSong(viewer: Viewer | null, input: SharedSongRequest) {
  const unavailable = { kind: "unavailable" } as const;
  if (!input || typeof input !== "object") return unavailable;
  const { accountId, ownerId, listKey, songId, replaceSessionId } = input;
  if ((viewer && !viewer.isGuest ? viewer.userId : null) !== accountId) {
    return { kind: "account-changed" } as const;
  }
  const key = typeof listKey === "string" && parseListKey(listKey);
  if (
    !key || key !== listKey || !Number.isSafeInteger(songId) || songId <= 0 ||
    typeof ownerId !== "string" || !ownerId || ownerId === viewer?.userId
  ) return unavailable;

  const { rankings, songs } = schema;
  const [shared, ranked, active] = await Promise.all([
    db.select({ song: songs })
      .from(rankings)
      .innerJoin(songs, eq(rankings.songId, songs.id))
      .where(and(eq(rankings.userId, ownerId), eq(rankings.listKey, key), eq(rankings.songId, songId)))
      .get(),
    viewer && getRankingForSong(viewer.userId, key, songId),
    viewer && getActiveSession(viewer.userId, key),
  ]);
  if (!shared) return unavailable;
  if (ranked) return { kind: "ranked" } as const;
  const list = await getListInfo(key);
  if (list.key !== key) return unavailable;
  if (active?.targetSongId === songId || active?.pairSongId === songId) {
    return { kind: "resume", list } as const;
  }
  if (active?.questionsAsked && active.id !== replaceSessionId) {
    return { kind: "confirm", sessionId: active.id } as const;
  }
  return { kind: "start", list, target: shared.song } as const;
}
