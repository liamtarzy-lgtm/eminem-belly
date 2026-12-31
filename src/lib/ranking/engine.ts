import "server-only";
import { revalidatePath } from "next/cache";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseListKey, type ListInfo, type ListKey } from "@/lib/lists";
import { nextCandidate } from "./candidates";
import { dequeueSongs, nextQueuedSong } from "./rerank";
import { findSameSong, getListSongs, isSameSong } from "./same-song";
import {
  getActiveSession,
  getRankingCount,
  getSongAtPosition,
  getSongById,
  getSongInRangeExcluding,
} from "./queries";

// Shared by the web server actions and the authenticated mobile API.
// Only the callers resolve identity and list selection from the request.
const { rankings, comparisons, insertionSessions } = schema;

export function safeRevalidate(...paths: string[]) {
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // ignore — outside Next.js runtime (scripts)
    }
  }
}

export type Song = typeof schema.songs.$inferSelect;

export type Step =
  | { kind: "done"; finalPosition: number; targetSongId: number; count?: number }
  | {
      kind: "compare";
      sessionId: number;
      target: Song;
      opponent: Song;
      /** true when neither song is ranked yet (first question of a list) */
      isPair: boolean;
      progress: { current: number; max: number };
    };

function calcMaxQuestions(rangeSize: number): number {
  if (rangeSize <= 1) return 1;
  return Math.ceil(Math.log2(rangeSize));
}

// ── Position helpers (all scoped to one user's list) ───────────────────
// Shifts go through negative positions to dodge the unique
// (user, list, position) index mid-update.

type Writer = Pick<typeof db, "run" | "delete" | "update">;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class StaleComparison extends Error {}

function shiftUpFrom(tx: Writer, userId: string, listKey: ListKey, from: number) {
  return [
    tx.run(
      sql`UPDATE rankings SET position = -(position + 1) WHERE user_id = ${userId} AND list_key = ${listKey} AND position >= ${from}`,
    ),
    tx.run(
      sql`UPDATE rankings SET position = -position WHERE user_id = ${userId} AND list_key = ${listKey} AND position < 0`,
    ),
  ] as const;
}

// Delete a song from a list and close the gap, as batch statements.
export function removeStatements(userId: string, listKey: ListKey, songId: number, tx: Writer = db) {
  return [
    // A later re-insertion next to the same song must not restore an undone tie.
    tx.update(rankings).set({ tiedWithSongId: null }).where(and(
      eq(rankings.userId, userId), eq(rankings.listKey, listKey), eq(rankings.tiedWithSongId, songId),
    )),
    tx.run(
      sql`UPDATE rankings SET position = -(position - 1) WHERE user_id = ${userId} AND list_key = ${listKey} AND position > (SELECT position FROM rankings WHERE user_id = ${userId} AND list_key = ${listKey} AND song_id = ${songId})`,
    ),
    tx
      .delete(rankings)
      .where(
        and(
          eq(rankings.userId, userId),
          eq(rankings.listKey, listKey),
          eq(rankings.songId, songId),
        ),
      ),
    tx.run(
      sql`UPDATE rankings SET position = -position WHERE user_id = ${userId} AND list_key = ${listKey} AND position < 0`,
    ),
  ] as const;
}

function abandonActiveSessionsQuery(userId: string, listKey: ListKey, tx: Writer = db) {
  return tx
    .update(insertionSessions)
    .set({ status: "abandoned", completedAt: new Date() })
    .where(
      and(
        eq(insertionSessions.userId, userId),
        eq(insertionSessions.listKey, listKey),
        eq(insertionSessions.status, "active"),
      ),
    );
}

type Session = typeof insertionSessions.$inferSelect;

async function loadSession(userId: string, sessionId: number, client: Pick<typeof db, "select"> = db) {
  const session = await client
    .select()
    .from(insertionSessions)
    .where(and(eq(insertionSessions.id, sessionId), eq(insertionSessions.userId, userId),
      eq(insertionSessions.status, "active")))
    .get();
  if (!session) throw new StaleComparison();
  return session;
}

function listKeyOf(session: Session): ListKey {
  const key = parseListKey(session.listKey);
  if (!key || key !== session.listKey) throw new StaleComparison();
  return key;
}

// ── Starting a placement ────────────────────────────────────────────────

export async function startInsertionIn(userId: string, list: ListInfo, target: Song, firstPick?: "pair" | "solo"): Promise<Step>;
export async function startInsertionIn(userId: string, list: ListInfo, target: Song, firstPick: "suggest"): Promise<Step | null>;
export async function startInsertionIn(
  userId: string,
  list: ListInfo,
  target: Song,
  firstPick: "pair" | "solo" | "suggest" = "pair",
): Promise<Step | null> {
  const listKey = list.key;
  const ranked = await getListSongs(userId, listKey);
  const N = ranked.length;
  const existing = findSameSong(ranked, target);
  if (existing) {
    // A re-rank can queue two copies of one song. Only the first is placed.
    await dequeueSongs(userId, listKey, [target.id]);
    return { kind: "done", finalPosition: existing.position, targetSongId: existing.id };
  }

  if (N === 0) {
    if (list.kind === "artist") await recordUserArtist(userId, list.artist.id);
    // From a shared list, the visitor explicitly chose this song. They can
    // place it first without having to rank a second, unfamiliar track.
    const pair = firstPick === "solo" ? null : await nextCandidate(userId, list, [target]);
    if (!pair) {
      // Refreshing All songs after an artist-only pick can surface that
      // recording as the sole recommendation. Wait for an explicit pick.
      if (firstPick === "suggest" && list.kind === "all") return null;
      await db.batch([
        abandonActiveSessionsQuery(userId, listKey),
        db.insert(rankings).values({
          userId,
          listKey,
          songId: target.id,
          position: 1,
          updatedAt: new Date(),
        }),
        dequeueSongs(userId, listKey, [target.id]),
      ]);
      safeRevalidate("/", "/list");
      return { kind: "done", finalPosition: 1, targetSongId: target.id, count: 1 };
    }
    const [, inserted] = await db.batch([
      abandonActiveSessionsQuery(userId, listKey),
      db
        .insert(insertionSessions)
        .values({
          userId,
          listKey,
          targetSongId: target.id,
          pairSongId: pair.id,
          low: 1,
          high: 1,
          skippedOpponentIds: [],
          status: "active",
          isRecompare: false,
          questionsAsked: 0,
          maxQuestions: 1,
        })
        .returning(),
    ]);
    return {
      kind: "compare",
      sessionId: inserted[0].id,
      target,
      opponent: pair,
      isPair: true,
      progress: { current: 1, max: 1 },
    };
  }

  const low = 1;
  const high = N + 1;
  const maxQuestions = calcMaxQuestions(high - low + 1);
  const midPosition = Math.floor((low + high) / 2);

  // Fetch the opponent while (atomically, in order) abandoning any old
  // session and creating the new one.
  const [opponent, [, inserted]] = await Promise.all([
    getSongAtPosition(userId, listKey, midPosition),
    db.batch([
      abandonActiveSessionsQuery(userId, listKey),
      db
        .insert(insertionSessions)
        .values({
          userId,
          listKey,
          targetSongId: target.id,
          low,
          high,
          skippedOpponentIds: [],
          status: "active",
          isRecompare: false,
          questionsAsked: 0,
          maxQuestions,
        })
        .returning(),
    ]),
  ]);
  if (!opponent) throw new Error(`No song at position ${midPosition}`);

  return {
    kind: "compare",
    sessionId: inserted[0].id,
    target,
    opponent: opponent.song,
    isPair: false,
    progress: { current: 1, max: maxQuestions },
  };
}

export async function skipOpponentIn(
  userId: string,
  list: ListInfo,
  sessionId: number,
  opponentSongId: number,
): Promise<Step> {
  const session = await loadSession(userId, sessionId);
  const listKey = listKeyOf(session);
  const target = await getSongById(session.targetSongId);
  if (!target) throw new Error("Target song missing");

  const newSkipped = [...session.skippedOpponentIds, opponentSongId];

  if (session.pairSongId) {
    // Swap the pair song for another unranked one.
    const skippedSongs = (
      await Promise.all(newSkipped.map((id) => getSongById(id)))
    ).filter((s): s is Song => !!s);
    const pair = list.key === listKey ? await nextCandidate(userId, list, [target, ...skippedSongs]) : null;
    if (!pair) {
      // Nothing else to compare against — the target becomes #1 on its own.
      const count = await finishAfterSkip(session, 1, newSkipped);
      return { kind: "done", finalPosition: 1, targetSongId: target.id, count };
    }
    await db
      .update(insertionSessions)
      .set({ skippedOpponentIds: newSkipped, pairSongId: pair.id })
      .where(eq(insertionSessions.id, sessionId))
      .run();
    return {
      kind: "compare",
      sessionId,
      target,
      opponent: pair,
      isPair: true,
      progress: { current: 1, max: 1 },
    };
  }

  const next = await getSongInRangeExcluding(userId, listKey, session.low, session.high, [
    ...newSkipped,
    session.targetSongId,
  ]);
  if (!next) {
    const count = await finishAfterSkip(session, session.low, newSkipped);
    return { kind: "done", finalPosition: session.low, targetSongId: session.targetSongId, count };
  }

  await db
    .update(insertionSessions)
    .set({ skippedOpponentIds: newSkipped })
    .where(eq(insertionSessions.id, sessionId))
    .run();

  return {
    kind: "compare",
    sessionId,
    target,
    opponent: next.song,
    isPair: false,
    progress: { current: session.questionsAsked + 1, max: session.maxQuestions },
  };
}

// The user↔artist join: recorded when someone picks, switches to, or
// ranks in an artist's list (covers the default Eminem list for new users).
export async function recordUserArtist(userId: string, artistId: number) {
  await db.insert(schema.userArtists).values({ userId, artistId }).onConflictDoNothing().run();
}

export type CompareStep = Extract<Step, { kind: "compare" }>;

export async function getOrStartNextStepIn(userId: string, list: ListInfo): Promise<CompareStep | null> {
  const [active, firstQueued] = await Promise.all([
    getActiveStepIn(userId, list.key), nextQueuedSong(userId, list.key, true),
  ]);
  if (active) return active;

  const tried: Song[] = [];
  for (let attempts = 0; attempts < 5; attempts++) {
    // A queued copy of a ranked song is dropped, so look at the queue again.
    const queued = attempts === 0 ? firstQueued : await nextQueuedSong(userId, list.key, true);
    const rec = queued?.song ?? await nextCandidate(userId, list, tried);
    if (!rec) return null;
    tried.push(rec);
    const result = await startInsertionIn(userId, list, rec, "suggest");
    if (!result) return null;
    if (result.kind === "compare") return result;
  }
  return null;
}

export async function getActiveStepIn(
  userId: string,
  listKey: ListKey,
): Promise<CompareStep | null> {
  const session = await getActiveSession(userId, listKey);
  return session ? getSessionStep(session) : null;
}

// Sessions saved before copies were recognized can still ask someone to
// compare a song with itself. Close those so the next song comes up.
async function closeSession(session: Session) {
  await db
    .update(insertionSessions)
    .set({ status: "abandoned", completedAt: new Date() })
    .where(and(eq(insertionSessions.id, session.id), eq(insertionSessions.status, "active")))
    .run();
  return null;
}

export async function getSessionStep(session: Session): Promise<CompareStep | null> {
  const { userId } = session;
  const listKey = listKeyOf(session);
  if (session.pairSongId) {
    const [target, pair, count] = await Promise.all([
      getSongById(session.targetSongId), getSongById(session.pairSongId), getRankingCount(userId, listKey),
    ]);
    // Another device may have finished the first pair while this device
    // was looking up a recommendation. Never re-offer a stale starter.
    if (count || !target || !pair || isSameSong(target, pair)) return closeSession(session);
    return {
      kind: "compare",
      sessionId: session.id,
      target,
      opponent: pair,
      isPair: true,
      progress: { current: 1, max: 1 },
    };
  }

  const [target, ranked, next] = await Promise.all([
    getSongById(session.targetSongId),
    getListSongs(userId, listKey),
    getSongInRangeExcluding(userId, listKey, session.low, session.high, [
      ...session.skippedOpponentIds,
      session.targetSongId,
    ]),
  ]);
  if (target && findSameSong(ranked, target)) return closeSession(session);
  if (!target || !next) return null;

  return {
    kind: "compare",
    sessionId: session.id,
    target,
    opponent: next.song,
    isPair: false,
    progress: { current: session.questionsAsked + 1, max: session.maxQuestions },
  };
}

// Commit a completed placement with its comparison, tie and list position
// in one transaction. Neither client can see half of the other one's vote.
async function placeAndComplete(
  tx: Transaction, session: Session, position: number,
  patch: Partial<typeof insertionSessions.$inferInsert>, tie: number | null = null,
) {
  const { userId, targetSongId } = session;
  const listKey = listKeyOf(session);
  for (const statement of shiftUpFrom(tx, userId, listKey, position)) await statement;
  await tx.insert(rankings).values({
    userId, listKey, songId: targetSongId, position, tiedWithSongId: tie,
  });
  if (tie) {
    await tx.update(rankings).set({ tiedWithSongId: targetSongId }).where(and(
      eq(rankings.userId, userId), eq(rankings.listKey, listKey), eq(rankings.songId, tie),
    ));
  }
  await dequeueSongs(userId, listKey, [targetSongId], tx);
  await tx.update(insertionSessions).set({ ...patch, status: "completed", completedAt: new Date() })
    .where(eq(insertionSessions.id, session.id));
  const depth = await tx.select({ count: sql<number>`count(*)` }).from(rankings)
    .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey))).get();
  return depth!.count;
}

async function finishAfterSkip(session: Session, position: number, skippedOpponentIds: number[]) {
  const count = await db.transaction(async tx => {
    const current = await loadSession(session.userId, session.id, tx);
    if (current.questionsAsked !== session.questionsAsked || current.pairSongId !== session.pairSongId ||
        current.skippedOpponentIds.length !== session.skippedOpponentIds.length) throw new StaleComparison();
    return placeAndComplete(tx, session, position, { skippedOpponentIds, pairSongId: null });
  });
  safeRevalidate("/", "/list");
  return count;
}

export async function answerIn(
  userId: string, sessionId: number, opponentSongId: number, choice: "win" | "lose" | "tie",
  expected?: { listKey: ListKey; targetId: number },
): Promise<Step> {
  const result = await db.transaction(async (tx): Promise<Step> => {
    // Hold the write lock from validation through placement. Two devices
    // may have displayed the same opponent before either one voted.
    const session = await loadSession(userId, sessionId, tx);
    const listKey = listKeyOf(session);
    const { targetSongId, pairSongId } = session;
    if (expected && (listKey !== expected.listKey || targetSongId !== expected.targetId)) {
      throw new StaleComparison();
    }
    const tied = choice === "tie";
    const [winnerSongId, loserSongId] = choice === "lose"
      ? [opponentSongId, targetSongId] : [targetSongId, opponentSongId];
    const comparison = tx.insert(comparisons).values({
      userId, listKey, sessionId, winnerSongId, loserSongId,
    });

    if (pairSongId) {
      if (pairSongId !== opponentSongId) throw new StaleComparison();
      const existing = await tx.select({ id: rankings.id }).from(rankings)
        .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey))).get();
      if (existing) throw new StaleComparison();
      await tx.insert(rankings).values([
        { userId, listKey, position: 1, songId: winnerSongId, tiedWithSongId: tied ? loserSongId : null },
        { userId, listKey, position: 2, songId: loserSongId, tiedWithSongId: tied ? winnerSongId : null },
      ]);
      await dequeueSongs(userId, listKey, [winnerSongId, loserSongId], tx);
      await comparison;
      await tx.update(insertionSessions).set({ status: "completed", completedAt: new Date(), questionsAsked: 1 })
        .where(eq(insertionSessions.id, session.id));
      return { kind: "done", finalPosition: choice === "lose" ? 2 : 1, targetSongId, count: 2 };
    }

    const excluded = [...session.skippedOpponentIds, targetSongId];
    const opponent = await getSongInRangeExcluding(userId, listKey, session.low, session.high, excluded, tx);
    if (opponent?.song.id !== opponentSongId) throw new StaleComparison();
    const questionsAsked = session.questionsAsked + 1;
    await comparison;
    if (tied) {
      const count = await placeAndComplete(tx, session, opponent.position, { questionsAsked }, opponentSongId);
      return { kind: "done", finalPosition: opponent.position, targetSongId, count };
    }

    const low = choice === "win" ? session.low : opponent.position + 1;
    const high = choice === "win" ? opponent.position : session.high;
    const patch = { low, high, questionsAsked };
    const next = low < high && await getSongInRangeExcluding(userId, listKey, low, high, excluded, tx);
    if (!next) {
      const count = await placeAndComplete(tx, session, low, patch);
      return { kind: "done", finalPosition: low, targetSongId, count };
    }

    const target = await tx.select().from(schema.songs).where(eq(schema.songs.id, targetSongId)).get();
    if (!target) throw new StaleComparison();
    await tx.update(insertionSessions).set(patch).where(eq(insertionSessions.id, sessionId));
    return {
      kind: "compare", sessionId, target, opponent: next.song, isPair: false,
      progress: { current: Math.min(questionsAsked + 1, session.maxQuestions), max: session.maxQuestions },
    };
  });
  if (result.kind === "done") safeRevalidate("/", "/list");
  return result;
}

function lastComparison(userId: string, listKey: ListKey, client: Pick<typeof db, "select">) {
  return client.select({ id: comparisons.id, sessionId: comparisons.sessionId }).from(comparisons)
    .where(and(eq(comparisons.userId, userId), eq(comparisons.listKey, listKey)))
    .orderBy(desc(comparisons.id)).limit(1).get();
}

export async function latestComparisonId(userId: string, listKey: ListKey) {
  const last = await lastComparison(userId, listKey, db);
  return last?.sessionId ? last.id : null;
}

export async function undoLastIn(userId: string, listKey: ListKey, activeSessionId?: number, undoId?: number) {
  const ok = await db.transaction(async tx => {
    const last = await lastComparison(userId, listKey, tx);
    if (!last?.sessionId || (undoId !== undefined && last.id !== undoId)) return false;
    const session = await tx.select().from(insertionSessions).where(and(
      eq(insertionSessions.id, last.sessionId), eq(insertionSessions.userId, userId),
      eq(insertionSessions.listKey, listKey),
    )).get();
    if (!session || (activeSessionId !== undefined &&
      (session.id !== activeSessionId || session.status !== "active"))) return false;

    if (session.status === "completed") {
      const ids = session.pairSongId ? [session.targetSongId, session.pairSongId] : [session.targetSongId];
      for (const id of ids) {
        for (const statement of removeStatements(userId, listKey, id, tx)) await statement;
      }
    }
    await abandonActiveSessionsQuery(userId, listKey, tx);
    await tx.delete(comparisons).where(eq(comparisons.id, last.id));

    // Replay the remaining comparisons against the current song positions.
    // Join once to avoid a round trip for each previous question.
    const remaining = await tx.select({ winner: comparisons.winnerSongId, position: rankings.position })
      .from(comparisons).leftJoin(rankings, and(
        eq(rankings.userId, userId), eq(rankings.listKey, listKey),
        eq(rankings.songId, sql`CASE WHEN ${comparisons.winnerSongId} = ${session.targetSongId}
          THEN ${comparisons.loserSongId} ELSE ${comparisons.winnerSongId} END`),
      )).where(eq(comparisons.sessionId, session.id)).orderBy(asc(comparisons.id));
    const depth = await tx.select({ count: sql<number>`count(*)` }).from(rankings)
      .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey))).get();
    let low = 1;
    let high = depth!.count + 1;
    for (const row of remaining) {
      if (row.position === null) continue;
      if (row.winner === session.targetSongId) high = row.position;
      else low = row.position + 1;
    }
    await tx.update(insertionSessions).set({
      status: "active", completedAt: null, low, high, questionsAsked: remaining.length,
    }).where(eq(insertionSessions.id, session.id));
    return true;
  });
  if (ok) safeRevalidate("/", "/list");
  return { ok };
}
