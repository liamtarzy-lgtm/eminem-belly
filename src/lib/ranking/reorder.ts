import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import { moveDestination } from "@/lib/move";
import { getSongById, songDisplayRanks } from "./queries";
import { dequeueSongs, songListSnapshot, songListVersion } from "./rerank";

const { rankings, insertionSessions, comparisons } = schema;
const draftSchema = z.object({
  version: z.string().optional(),
  choices: z.array(z.enum(["target", "opponent", "tie"])).max(32),
});
export type SongReorder = z.infer<typeof draftSchema>;
const unavailable = { kind: "unavailable" } as const;

// Stage only changed rows at negative positions to avoid unique-index
// collisions. A single bound JSON value also works for long lists.
async function applyMoves(
  tx: Pick<typeof db, "run">, userId: string, listKey: ListKey,
  moves: { id: number; position: number; tie: number | null }[],
) {
  if (!moves.length) return;
  const patch = JSON.stringify(moves);
  await tx.run(sql`UPDATE rankings SET position = -position
    WHERE user_id = ${userId} AND list_key = ${listKey}
    AND song_id IN (SELECT value ->> 'id' FROM json_each(${patch}))`);
  await tx.run(sql`UPDATE rankings SET position = value ->> 'position',
    tied_with_song_id = value ->> 'tie', updated_at = unixepoch()
    FROM json_each(${patch})
    WHERE user_id = ${userId} AND list_key = ${listKey} AND song_id = value ->> 'id'`);
}

export async function moveSongInList(
  userId: string, listKey: ListKey, version: string, songId: number, toIndex: number,
) {
  if (!Number.isSafeInteger(songId) || !Number.isSafeInteger(toIndex) || toIndex < 0) return "stale";
  return db.transaction(async tx => {
    const { rows, active } = await songListSnapshot(tx, userId, listKey);
    const from = rows.findIndex(row => row.song.id === songId);
    if (from < 0 || toIndex >= rows.length || songListVersion(userId, listKey, rows, active) !== version) {
      return "stale";
    }
    if (from === toIndex) return "ok";
    // The first question spans the full list. After an answer, the search
    // bounds depend on this exact order. Never discard an unfinished choice.
    if (active?.questionsAsked) return "busy";

    const ranks = songDisplayRanks(rows);
    const to = moveDestination(ranks, from, toIndex);
    // Give the moved song a distinct group. Reconnect its former peers even
    // when the song removed from the middle was their only link.
    const order = rows.map((row, i) => ({ ...row, group: i === from ? 0 : ranks[i] }));
    const [target] = order.splice(from, 1);
    order.splice(to, 0, target);
    const moves = order.flatMap(({ song, group, position, tiedWithSongId }, i) => {
      const prev = order[i - 1];
      const next = order[i + 1];
      let tie = tiedWithSongId;
      if (group === ranks[from]) tie = prev?.group === group ? prev.song.id : null;
      // A stale link must not create a tie when two songs become neighbors.
      else if (group === 0 || tie === songId ||
        (prev?.song.id === tie && prev.group !== group) ||
        (next?.song.id === tie && next.group !== group)) tie = null;
      if (position === i + 1 && tie === tiedWithSongId) return [];
      return [{ id: song.id, position: i + 1, tie }];
    });
    await applyMoves(tx, userId, listKey, moves);
    return "ok";
  });
}

// A shared re-rank must never reinsert a song removed in another tab.
export async function reorderSong(
  userId: string, listKey: ListKey, songId: number, draft: SongReorder, replaceSessionId?: number,
) {
  const result = await placeSong(userId, listKey, songId, draft, "existing", replaceSessionId);
  return result.kind === "solo" ? unavailable : result;
}

// The caller resolves the picked track and its destination on the server.
// Determine whether it's a new insertion from the destination's actual order.
export async function placePickedSong(
  userId: string, listKey: ListKey, songId: number, draft: SongReorder, replaceSessionId?: number,
  useStarterPair = false,
) {
  return placeSong(userId, listKey, songId, draft, useStarterPair ? "browse" : "pick", replaceSessionId);
}

export async function placeQueuedSong(
  userId: string, listKey: ListKey, songId: number, queueId: number, draft: SongReorder, replaceSessionId?: number,
) {
  return placeSong(userId, listKey, songId, draft, "pick", replaceSessionId, queueId);
}

// Replaying a short set of choices keeps the original list visible until
// the last pick. Closing the dialog or going back requires no rollback.
async function placeSong(
  userId: string, listKey: ListKey, songId: number, draft: SongReorder,
  mode: "existing" | "pick" | "browse", replaceSessionId?: number, queueId?: number,
) {
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) return unavailable;
  const { choices } = parsed.data;
  const inList = and(eq(rankings.userId, userId), eq(rankings.listKey, listKey));
  const fields = { id: rankings.songId, tie: rankings.tiedWithSongId };
  const rows = await db.select(fields).from(rankings).where(inList).orderBy(asc(rankings.position));
  if (queueId && (!rows.length || rows.some(row => row.id === songId))) return unavailable;
  const active = and(
    eq(insertionSessions.userId, userId), eq(insertionSessions.listKey, listKey),
    eq(insertionSessions.status, "active"),
  );
  // The home page already chose two starter songs. Borrow one to compare
  // without changing that pair until the viewer finishes the dialog.
  const useStarter = mode === "browse" && !rows.length;
  const starter = useStarter ? await db.select().from(insertionSessions).where(active).get() : undefined;
  const pairSongId = starter?.pairSongId
    ? (starter.targetSongId === songId ? starter.pairSongId : starter.targetSongId)
    : null;
  if (pairSongId === songId) return unavailable;
  const version = createHash("sha256")
    .update(JSON.stringify([userId, listKey, songId, rows, starter?.id, starter?.targetSongId, starter?.pairSongId]))
    .digest("base64url");
  if ((choices.length || parsed.data.version !== undefined) && parsed.data.version !== version) return unavailable;

  // Recover adjacent tie groups before taking the target out, so removing
  // the middle member of a tie leaves its other members together.
  const groups: number[][] = pairSongId ? [[pairSongId]] : [];
  for (const [i, row] of rows.entries()) {
    const prev = rows[i - 1];
    if (prev && (prev.tie === row.id || row.tie === prev.id)) groups.at(-1)!.push(row.id);
    else groups.push([row.id]);
  }
  const original = groups.find((group) => group.includes(songId));
  if (!original && mode === "existing") return unavailable;
  if (original && rows.length === 1) return { kind: "solo" } as const;
  if (original) original.splice(original.indexOf(songId), 1);
  const peers = groups.filter((group) => group.length);
  const max = Math.ceil(Math.log2(peers.length + 1));
  let low = 0;
  let high = peers.length;
  let tied = false;
  const opponents: number[] = [];
  for (const choice of choices) {
    if (low === high || tied) return unavailable;
    const mid = Math.floor((low + high) / 2);
    opponents.push(peers[mid][0]);
    if (choice === "target") high = mid;
    else if (choice === "opponent") low = mid + 1;
    else {
      low = mid;
      tied = true;
    }
  }
  if (!tied && low < high) {
    const opponent = await getSongById(peers[Math.floor((low + high) / 2)][0]);
    if (!opponent) return unavailable;
    return {
      kind: "compare", opponent, progress: { current: choices.length + 1, max },
      reorder: { version, choices },
    } as const;
  }

  if (tied && pairSongId) peers[low].unshift(songId);
  else if (tied) peers[low].push(songId);
  else peers.splice(low, 0, [songId]);
  const oldRows = new Map(rows.map((row, i) => [row.id, { ...row, position: i + 1 }]));
  let position = 0;
  const order = peers.flatMap((group) => group.map((id, i) => {
    const old = oldRows.get(id);
    // Only rebuild links in the groups we edited. A link from each member
    // to the previous one is sufficient for the display-rank calculation.
    const tie = group === original || group === peers[low] || old?.tie === songId
      ? group[i - 1] ?? null : old?.tie ?? null;
    return { id, position: ++position, tie };
  }));
  const target = order.find((row) => row.id === songId)!;
  const moves = order.filter((move) => {
    const old = oldRows.get(move.id);
    return old && (old.position !== move.position || old.tie !== move.tie);
  });
  // A reordering or no-op never increases list depth, even at a milestone.
  const placed = { kind: "ranked", count: original ? undefined : order.length } as const;
  if (original && !moves.length) return placed;

  return db.transaction(async (tx) => {
    // Recheck under the write lock. A different tab may have changed either
    // the ranking or the unfinished insertion while the dialog was open.
    const fresh = await tx.select(fields).from(rankings).where(inList).orderBy(asc(rankings.position));
    if (JSON.stringify(fresh) !== JSON.stringify(rows)) return unavailable;
    if (queueId && !await tx.select({ id: insertionSessions.id }).from(insertionSessions)
      .where(and(eq(insertionSessions.id, queueId), eq(insertionSessions.status, "queued"),
        eq(insertionSessions.userId, userId), eq(insertionSessions.listKey, listKey),
        eq(insertionSessions.targetSongId, songId))).get()) return unavailable;
    const current = await tx.select().from(insertionSessions).where(active).get();
    if (useStarter && (current?.id !== starter?.id || current?.targetSongId !== starter?.targetSongId ||
      current?.pairSongId !== starter?.pairSongId)) return unavailable;
    if (current?.questionsAsked && current.id !== replaceSessionId) {
      return { kind: "confirm", sessionId: current.id } as const;
    }
    const now = new Date();
    if (current) {
      await tx.update(insertionSessions).set({ status: "abandoned", completedAt: now }).where(active);
    }
    await applyMoves(tx, userId, listKey, moves);
    if (!original) {
      const additions = pairSongId ? order : [target];
      await tx.insert(rankings).values(additions.map(row => ({
        userId, listKey, songId: row.id, position: row.position,
        tiedWithSongId: pairSongId && tied && row.id === songId ? pairSongId : row.tie,
        updatedAt: now,
      })));
      await dequeueSongs(userId, listKey, additions.map(row => row.id), tx);
    }
    // On an empty list there was no comparison to log or undo.
    if (!opponents.length) return placed;
    const [session] = await tx.insert(insertionSessions).values({
      userId, listKey, targetSongId: songId, pairSongId, isRecompare: !!original, status: "completed",
      completedAt: now, low: target.position, high: target.position, questionsAsked: choices.length, maxQuestions: max,
    }).returning({ id: insertionSessions.id });
    await tx.insert(comparisons).values(opponents.map((opponent, i) => ({
      userId, listKey, sessionId: session.id,
      winnerSongId: choices[i] === "opponent" ? opponent : songId,
      loserSongId: choices[i] === "opponent" ? songId : opponent,
    })));
    return placed;
  });
}
