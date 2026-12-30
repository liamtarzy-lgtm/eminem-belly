import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { visibleToFriends } from "@/lib/friends/visibility";
import { getListInfo, parseListKey } from "@/lib/lists";
import type { Viewer } from "@/lib/session";
import type { SongReorder } from "./reorder";
import { getActiveSession, getRankingForSong, getSongInRangeExcluding } from "./queries";

export type SharedSongAnswer = {
  sessionId: number;
  opponentSongId: number;
  choice: "target" | "opponent" | "tie" | "back";
};

export type SharedSongRequest = {
  accountId: string | null;
  ownerId: string;
  listKey: string;
  songId: number;
  replaceSessionId?: number;
  answer?: SharedSongAnswer;
  reorder?: SongReorder;
};

// Resolve the song against the shared list, independently of the viewer's
// current artist cookie. Only the viewer's own list can be changed.
export async function resolveSharedSong(viewer: Viewer | null, input: SharedSongRequest) {
  const unavailable = { kind: "unavailable" } as const;
  if (!input || typeof input !== "object") return unavailable;
  const { accountId, ownerId, listKey, songId, replaceSessionId, answer } = input;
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
      .where(and(eq(rankings.userId, ownerId), eq(rankings.listKey, key), eq(rankings.songId, songId),
        visibleToFriends(ownerId, key)))
      .get(),
    viewer && getRankingForSong(viewer.userId, key, songId),
    viewer && getActiveSession(viewer.userId, key),
  ]);
  if (!shared) return unavailable;
  if (ranked && input.reorder === undefined) return { kind: "ranked" } as const;
  const list = await getListInfo(key);
  if (list.key !== key) return unavailable;
  if (input.reorder !== undefined) {
    if (!ranked || !viewer || answer !== undefined) return unavailable;
    return {
      kind: "reorder", userId: viewer.userId, list, target: shared.song, draft: input.reorder,
    } as const;
  }
  // A stale dialog must never start a new insertion, replace a newer one,
  // or apply its answer to the next opponent in another tab.
  if (answer !== undefined) {
    if (
      !answer || !active || active.id !== answer.sessionId ||
      (active.targetSongId !== songId && active.pairSongId !== songId) ||
      !["target", "opponent", "tie", "back"].includes(answer.choice) ||
      (answer.choice === "back" && !active.questionsAsked)
    ) return unavailable;
    const opponentId = active.pairSongId ?? (await getSongInRangeExcluding(
      active.userId, key, active.low, active.high,
      [...active.skippedOpponentIds, active.targetSongId],
    ))?.song.id;
    if (!opponentId || opponentId !== answer.opponentSongId) return unavailable;
    return { kind: "answer", list, session: active, answer } as const;
  }
  if (active?.targetSongId === songId || active?.pairSongId === songId) {
    return { kind: "resume", list, session: active } as const;
  }
  if (active?.questionsAsked && active.id !== replaceSessionId) {
    return { kind: "confirm", sessionId: active.id } as const;
  }
  return { kind: "start", list, target: shared.song } as const;
}
