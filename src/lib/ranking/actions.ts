"use server";

import { refresh, revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { withRanks } from "./song-options";
import { getFriendRanks, type FriendRanks } from "@/lib/friends/affinity";
import { getCurrentUserId, getOrCreateViewerId, getViewer, requireAccountId } from "@/lib/session";
import {
  getDeezerArtist,
  getDeezerTrack,
  searchArtists,
  type DeezerArtist,
} from "@/lib/deezer";
import {
  ALL_LIST,
  LIST_COOKIE,
  listCookieOptions,
  artistIdOf,
  artistListKey,
  getCurrentList,
  parseListKey,
  type ListInfo,
  type ListKey,
} from "@/lib/lists";
import { ensureSong, nextCandidate } from "./candidates";
import { getSongOptions, getSongRanks } from "./catalog";
import { resolveSharedSong, type SharedSongRequest } from "./shared";
import { moveSongInList, reorderSong, placePickedSong, placeQueuedSong, type SongReorder } from "./reorder";
import { dequeueSongs, nextQueuedSong, resetSongList } from "./rerank";
import { findSameSong, getListSongs, isSameSong } from "./same-song";
import { pickSchema, resolvePick, type SongDestination } from "./pick";
import {
  getActiveSession,
  getRankingForSong,
  getSongAtPosition,
  getSongById,
  getSongInRangeExcluding,
} from "./queries";

const { rankings, comparisons, insertionSessions } = schema;

function safeRevalidate(...paths: string[]) {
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

function shiftUpFrom(userId: string, listKey: ListKey, from: number, by = 1) {
  return [
    db.run(
      sql`UPDATE rankings SET position = -(position + ${by}) WHERE user_id = ${userId} AND list_key = ${listKey} AND position >= ${from}`,
    ),
    db.run(
      sql`UPDATE rankings SET position = -position WHERE user_id = ${userId} AND list_key = ${listKey} AND position < 0`,
    ),
  ] as const;
}

// Delete a song from a list and close the gap, as batch statements.
function removeStatements(userId: string, listKey: ListKey, songId: number) {
  return [
    db.run(
      sql`UPDATE rankings SET position = -(position - 1) WHERE user_id = ${userId} AND list_key = ${listKey} AND position > (SELECT position FROM rankings WHERE user_id = ${userId} AND list_key = ${listKey} AND song_id = ${songId})`,
    ),
    db
      .delete(rankings)
      .where(
        and(
          eq(rankings.userId, userId),
          eq(rankings.listKey, listKey),
          eq(rankings.songId, songId),
        ),
      ),
    db.run(
      sql`UPDATE rankings SET position = -position WHERE user_id = ${userId} AND list_key = ${listKey} AND position < 0`,
    ),
  ] as const;
}

function abandonActiveSessionsQuery(userId: string, listKey: ListKey) {
  return db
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

async function loadSession(userId: string, sessionId: number): Promise<Session> {
  const session = await db
    .select()
    .from(insertionSessions)
    .where(eq(insertionSessions.id, sessionId))
    .get();
  if (!session || session.userId !== userId || session.status !== "active") {
    throw new Error(`Invalid session ${sessionId}`);
  }
  return session;
}

function listKeyOf(session: Session): ListKey {
  return parseListKey(session.listKey) ?? ALL_LIST;
}

async function placeAndComplete(
  userId: string,
  session: Session,
  finalPosition: number,
  sessionPatch: Partial<typeof insertionSessions.$inferInsert>,
) {
  const listKey = listKeyOf(session);
  // Return the committed list depth in the existing write round trip.
  const [, , , , , [depth]] = await db.batch([
    ...shiftUpFrom(userId, listKey, finalPosition),
    db.insert(rankings).values({
      userId,
      listKey,
      songId: session.targetSongId,
      position: finalPosition,
      updatedAt: new Date(),
    }),
    dequeueSongs(userId, listKey, [session.targetSongId]),
    db
      .update(insertionSessions)
      .set({ ...sessionPatch, status: "completed", completedAt: new Date() })
      .where(eq(insertionSessions.id, session.id)),
    db.select({ count: sql<number>`count(*)` }).from(rankings)
      .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey))),
  ]);
  safeRevalidate("/", "/list");
  return depth.count;
}

// First question of an empty list: both songs get placed at once.
async function placePairAndComplete(
  userId: string,
  session: Session,
  winnerId: number,
  loserId: number,
  tied: boolean,
) {
  const listKey = listKeyOf(session);
  await db.batch([
    ...shiftUpFrom(userId, listKey, 1, 2),
    db.insert(rankings).values({
      userId,
      listKey,
      songId: winnerId,
      position: 1,
      tiedWithSongId: tied ? loserId : null,
      updatedAt: new Date(),
    }),
    db.insert(rankings).values({
      userId,
      listKey,
      songId: loserId,
      position: 2,
      tiedWithSongId: tied ? winnerId : null,
      updatedAt: new Date(),
    }),
    dequeueSongs(userId, listKey, [winnerId, loserId]),
    db.insert(comparisons).values({
      userId,
      listKey,
      winnerSongId: winnerId,
      loserSongId: loserId,
      sessionId: session.id,
    }),
    db
      .update(insertionSessions)
      .set({ status: "completed", completedAt: new Date(), questionsAsked: 1 })
      .where(eq(insertionSessions.id, session.id)),
  ]);
  safeRevalidate("/", "/list");
}

// ── Starting a placement ────────────────────────────────────────────────

async function startInsertionIn(userId: string, list: ListInfo, target: Song, firstPick?: "pair" | "solo"): Promise<Step>;
async function startInsertionIn(userId: string, list: ListInfo, target: Song, firstPick: "suggest"): Promise<Step | null>;
async function startInsertionIn(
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

/** Place a song that's already in the database (curated catalog / ranked). */
export async function startInsertion(songId: number): Promise<Step> {
  const userId = await getCurrentUserId();
  const [list, target] = await Promise.all([getCurrentList(), getSongById(songId)]);
  if (!target) throw new Error(`Song ${songId} not found`);
  return startInsertionIn(userId, list, target);
}

function sharedCard(song: Song) {
  const { id, title, primaryArtist, album, artUrl, previewUrl, deezerTrackId } = song;
  return { id, title, primaryArtist, album, artUrl, hasPreview: !!(previewUrl || deezerTrackId) };
}

async function matchCards(userId: string | null, list: ListInfo, target: Song, opponent: Song) {
  const friends: FriendRanks = userId
    ? await getFriendRanks(userId, list.key, [String(target.id), String(opponent.id)])
        .catch(() => ({}))
    : {};
  return { scope: list.label, friends, target: sharedCard(target), opponent: sharedCard(opponent) };
}

async function ownSongList(accountId: string, listKey: string) {
  const [viewer, list] = await Promise.all([getViewer(), getCurrentList()]);
  return viewer && !viewer.isGuest && viewer.userId === accountId && list.key === listKey ? list : null;
}

const changedSongList = { error: "Your account or list changed. Refresh and try again." };

export async function moveRankedSong(
  accountId: string, listKey: ListKey, version: string, songId: number, toIndex: number,
): Promise<{ error?: string }> {
  const list = await ownSongList(accountId, listKey);
  if (!list) return changedSongList;
  const result = await moveSongInList(accountId, list.key, version, songId, toIndex);
  if (result === "busy") return { error: "Finish or cancel your current comparison before moving songs." };
  if (result === "stale") {
    safeRevalidate("/list");
    return { error: "Your list changed. Try moving the song again." };
  }
  safeRevalidate("/", "/list");
  return {};
}

export async function rerankAllSongs(accountId: string, listKey: string, version: string) {
  const list = await ownSongList(accountId, listKey);
  if (!list || !await resetSongList(accountId, list.key, version)) return changedSongList;
  safeRevalidate("/", "/list");
}

export async function compareQueuedSong(
  accountId: string, listKey: string,
  answer?: { queueId: number; draft: SongReorder; replaceSessionId?: number },
) {
  const list = await ownSongList(accountId, listKey);
  if (!list) return changedSongList;
  let next = await nextQueuedSong(accountId, list.key);
  let count: number | undefined;
  if (answer && (next?.id !== answer.queueId || !answer.draft?.version)) return changedSongList;
  while (next) {
    if (findSameSong(await getListSongs(accountId, list.key), next.song)) {
      await dequeueSongs(accountId, list.key, [next.song.id]);
      answer = undefined;
      next = await nextQueuedSong(accountId, list.key);
      continue;
    }
    const result = await placeQueuedSong(
      accountId, list.key, next.song.id, next.id, answer?.draft ?? { choices: [] }, answer?.replaceSessionId,
    );
    if (result.kind === "compare") {
      const cards = await matchCards(accountId, list, next.song, result.opponent);
      return {
        kind: "compare", ...cards, remaining: next.remaining, queueId: next.id, count,
        progress: result.progress, reorder: result.reorder,
      } as const;
    }
    if (result.kind === "confirm") return result;
    if (result.kind !== "ranked") return changedSongList;
    count = result.count;
    safeRevalidate("/", "/list");
    answer = undefined;
    next = await nextQueuedSong(accountId, list.key);
  }
  return { kind: "finished", count } as const;
}

async function copyInList(userId: string, listKey: ListKey, song: Song) {
  const [ranked, active] = await Promise.all([
    getListSongs(userId, listKey), getActiveSession(userId, listKey),
  ]);
  if (ranked.length || !active?.pairSongId) return findSameSong(ranked, song);
  const pair = await Promise.all([getSongById(active.targetSongId), getSongById(active.pairSongId)]);
  return findSameSong(pair.filter((s) => s !== undefined), song);
}

export async function rankPickedSong(input: {
  accountId: string | null;
  songId: number | null;
  deezerId: number | null;
  destination: SongDestination;
  draft: SongReorder;
  replaceSessionId?: number;
}) {
  const parsed = pickSchema.safeParse(input);
  if (!parsed.success) return { kind: "unavailable" } as const;
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  if (parsed.data.accountId !== accountId) return { kind: "account-changed" } as const;
  const browsing = parsed.data.destination.kind === "browse";
  const pick = await resolvePick(parsed.data, browsing ? await getCurrentList() : null);
  if (!pick) return { kind: "unavailable" } as const;
  const { song, list } = pick;
  const userId = viewer?.userId ?? await getOrCreateViewerId();
  // The picked track can be another copy of a song that is already ranked,
  // or of one in the home page's starting pair. Move that copy instead.
  const placed = await copyInList(userId, list.key, song) ?? song;
  const result = await placePickedSong(
    userId, list.key, placed.id, input.draft, parsed.data.replaceSessionId, browsing,
  );
  if (result.kind === "compare") {
    const cards = await matchCards(accountId, list, song, result.opponent);
    return { kind: "compare", ...cards, progress: result.progress, reorder: result.reorder } as const;
  }
  if (result.kind !== "ranked") return result;
  if (list.kind === "artist") await recordUserArtist(userId, list.artist.id);
  // Browse owns its scroll position and the catalog. Let the client refresh
  // the underlying home matchup only when the browser closes.
  const ranks = await getSongRanks(userId, list, true);
  return {
    kind: "ranked", listKey: list.key, scope: list.label, rank: ranks[`s${placed.id}`]?.rank, count: result.count,
    ranks: browsing ? ranks : undefined,
  } as const;
}

// Advance only the selected song. The home page's artist cookie and its
// automatic "next song" behavior don't apply on someone else's list.
export async function rankSharedSong(input: SharedSongRequest) {
  const viewer = await getViewer();
  const pick = await resolveSharedSong(viewer, input);
  if (pick.kind === "ranked") {
    refresh();
    return pick;
  }
  let step: Step | (Omit<CompareStep, "sessionId" | "isPair"> & { reorder: SongReorder }) | null;
  if (pick.kind === "reorder") {
    const result = await reorderSong(
      pick.userId, pick.list.key, pick.target.id, pick.draft, input.replaceSessionId,
    );
    if (result.kind !== "compare") {
      if (result.kind === "ranked") safeRevalidate("/", "/list");
      if (result.kind !== "confirm") refresh();
      return result;
    }
    step = { ...result, target: pick.target };
  } else if (pick.kind === "start") {
    step = await startInsertionIn(await getOrCreateViewerId(), pick.list, pick.target, "solo");
  } else if (pick.kind === "resume") {
    step = await getSessionStep(pick.session);
  } else if (pick.kind === "answer") {
    const { session, answer: { choice, opponentSongId } } = pick;
    if (choice === "back") {
      const undone = await undoLastIn(session.userId, pick.list.key, session.id);
      step = undone.ok ? await getActiveStepIn(session.userId, pick.list.key) : null;
      if (step?.sessionId !== session.id) return { kind: "unavailable" } as const;
    } else {
      step = choice === "tie"
        ? await tooToughChoice(session.id, opponentSongId)
        : await submitChoice(session.id, opponentSongId, choice === "target");
    }
  } else {
    return pick;
  }
  if (!step) return { kind: "unavailable" } as const;
  if (step.kind === "done") {
    refresh();
    return { kind: "ranked", count: step.count } as const;
  }
  const { progress, target, opponent } = step;
  const cards = await matchCards(viewer && !viewer.isGuest ? viewer.userId : null, pick.list, target, opponent);
  return {
    kind: "compare", progress, ...cards,
    ...("reorder" in step ? { reorder: step.reorder } : { sessionId: step.sessionId }),
  } as const;
}

/** Place a live Deezer track (search result in an artist / All list). */
export async function startInsertionFromDeezer(deezerId: number): Promise<Step> {
  const userId = await getCurrentUserId();
  const [list, track] = await Promise.all([getCurrentList(), getDeezerTrack(deezerId)]);
  if (!track) throw new Error(`Deezer track ${deezerId} not found`);
  const target = await ensureSong(track);
  return startInsertionIn(userId, list, target);
}

// ── Answering ───────────────────────────────────────────────────────────

export async function submitChoice(
  sessionId: number,
  opponentSongId: number,
  targetWon: boolean,
): Promise<Step> {
  const userId = await getCurrentUserId();
  const session = await loadSession(userId, sessionId);
  const listKey = listKeyOf(session);

  if (session.pairSongId) {
    const [w, l] = targetWon
      ? [session.targetSongId, session.pairSongId]
      : [session.pairSongId, session.targetSongId];
    await placePairAndComplete(userId, session, w, l, false);
    return { kind: "done", finalPosition: targetWon ? 1 : 2, targetSongId: session.targetSongId, count: 2 };
  }

  const [target, opponentRow] = await Promise.all([
    getSongById(session.targetSongId),
    getRankingForSong(userId, listKey, opponentSongId),
  ]);
  if (!target) throw new Error("Target song missing");
  if (!opponentRow) throw new Error("Opponent not in ranking");
  const opponentPosition = opponentRow.position;

  let newLow = session.low;
  let newHigh = session.high;
  if (targetWon) newHigh = opponentPosition;
  else newLow = opponentPosition + 1;

  const comparisonInsert = db.insert(comparisons).values({
    userId,
    listKey,
    winnerSongId: targetWon ? session.targetSongId : opponentSongId,
    loserSongId: targetWon ? opponentSongId : session.targetSongId,
    sessionId,
  });

  const newQuestionsAsked = session.questionsAsked + 1;
  const sessionPatch = { low: newLow, high: newHigh, questionsAsked: newQuestionsAsked };

  const next =
    newLow >= newHigh
      ? null
      : await getSongInRangeExcluding(userId, listKey, newLow, newHigh, [
          ...session.skippedOpponentIds,
          opponentSongId,
          session.targetSongId,
        ]);

  if (!next) {
    await comparisonInsert.run();
    const count = await placeAndComplete(userId, session, newLow, sessionPatch);
    return { kind: "done", finalPosition: newLow, targetSongId: session.targetSongId, count };
  }

  await db.batch([
    comparisonInsert,
    db.update(insertionSessions).set(sessionPatch).where(eq(insertionSessions.id, sessionId)),
  ]);

  return {
    kind: "compare",
    sessionId,
    target,
    opponent: next.song,
    isPair: false,
    progress: {
      current: Math.min(newQuestionsAsked + 1, session.maxQuestions),
      max: session.maxQuestions,
    },
  };
}

export async function skipOpponent(
  sessionId: number,
  opponentSongId: number,
): Promise<Step> {
  const userId = await getCurrentUserId();
  const session = await loadSession(userId, sessionId);
  const listKey = listKeyOf(session);
  const target = await getSongById(session.targetSongId);
  if (!target) throw new Error("Target song missing");

  const newSkipped = [...session.skippedOpponentIds, opponentSongId];

  if (session.pairSongId) {
    // Swap the pair song for another unranked one.
    const list = await getCurrentList();
    const skippedSongs = (
      await Promise.all(newSkipped.map((id) => getSongById(id)))
    ).filter((s): s is Song => !!s);
    const pair = list.key === listKey ? await nextCandidate(userId, list, [target, ...skippedSongs]) : null;
    if (!pair) {
      // Nothing else to compare against — the target becomes #1 on its own.
      const count = await placeAndComplete(userId, session, 1, { skippedOpponentIds: newSkipped, pairSongId: null });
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
    const count = await placeAndComplete(userId, session, session.low, { skippedOpponentIds: newSkipped });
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

export async function tooToughChoice(
  sessionId: number,
  opponentSongId: number,
): Promise<Step> {
  const userId = await getCurrentUserId();
  const session = await loadSession(userId, sessionId);
  const listKey = listKeyOf(session);

  if (session.pairSongId) {
    await placePairAndComplete(userId, session, session.targetSongId, session.pairSongId, true);
    return { kind: "done", finalPosition: 1, targetSongId: session.targetSongId, count: 2 };
  }

  const opponentRow = await getRankingForSong(userId, listKey, opponentSongId);
  if (!opponentRow) throw new Error("Opponent not in ranking");
  const finalPosition = opponentRow.position;

  await db
    .insert(comparisons)
    .values({
      userId,
      listKey,
      winnerSongId: session.targetSongId,
      loserSongId: opponentSongId,
      sessionId,
    })
    .run();

  const count = await placeAndComplete(userId, session, finalPosition, {
    questionsAsked: session.questionsAsked + 1,
  });

  // Target took the opponent's old slot; opponent shifted to +1. Tie them.
  const inList = (songId: number) =>
    and(eq(rankings.userId, userId), eq(rankings.listKey, listKey), eq(rankings.songId, songId));
  await db.batch([
    db.update(rankings).set({ tiedWithSongId: opponentSongId }).where(inList(session.targetSongId)),
    db.update(rankings).set({ tiedWithSongId: session.targetSongId }).where(inList(opponentSongId)),
  ]);

  return { kind: "done", finalPosition, targetSongId: session.targetSongId, count };
}

// ─── Saved songs ───────────────────────────────────────────────────────
export async function toggleSaved(songId: number): Promise<{ saved: boolean }> {
  // Saving needs an account — guests get sent to sign in.
  const userId = await requireAccountId();
  const existing = await db
    .select({ id: schema.savedSongs.id })
    .from(schema.savedSongs)
    .where(and(eq(schema.savedSongs.userId, userId), eq(schema.savedSongs.songId, songId)))
    .get();
  if (existing) {
    await db.delete(schema.savedSongs).where(eq(schema.savedSongs.id, existing.id)).run();
    safeRevalidate("/", "/list");
    return { saved: false };
  }
  await db.insert(schema.savedSongs).values({ userId, songId }).run();
  safeRevalidate("/", "/list");
  return { saved: true };
}

export async function removeSavedForm(formData: FormData): Promise<void> {
  const songId = Number(formData.get("songId"));
  await toggleSaved(songId);
}

export async function cancelSession(sessionId: number) {
  const userId = await getCurrentUserId();
  const changed = await db
    .update(insertionSessions)
    .set({ status: "abandoned", completedAt: new Date() })
    .where(and(eq(insertionSessions.id, sessionId), eq(insertionSessions.userId, userId),
      eq(insertionSessions.status, "active")))
    .returning({ questionsAsked: insertionSessions.questionsAsked })
    .get();
  safeRevalidate("/", "/list");
  return { ok: !!changed, abandoned: !!changed?.questionsAsked };
}

export async function removeSongFromRanking(songId: number): Promise<void> {
  const userId = await getCurrentUserId();
  const list = await getCurrentList();
  await db.batch(removeStatements(userId, list.key, songId));
  safeRevalidate("/", "/list");
}

export async function startRecompare(songId: number): Promise<Step> {
  const userId = await getCurrentUserId();
  const [list, target] = await Promise.all([getCurrentList(), getSongById(songId)]);
  if (!target) throw new Error(`Song ${songId} not found`);
  await db.batch(removeStatements(userId, list.key, songId));
  return startInsertionIn(userId, list, target);
}

// ── Undo ────────────────────────────────────────────────────────────────

export async function undoLastAction(): Promise<{ ok: boolean }> {
  const userId = await getCurrentUserId();
  const { key: listKey } = await getCurrentList();
  return undoLastIn(userId, listKey);
}

async function undoLastIn(userId: string, listKey: ListKey, activeSessionId?: number) {
  const lastComparison = await db
    .select()
    .from(comparisons)
    .where(and(eq(comparisons.userId, userId), eq(comparisons.listKey, listKey)))
    .orderBy(desc(comparisons.id))
    .limit(1)
    .get();
  if (!lastComparison?.sessionId) return { ok: false };
  if (activeSessionId !== undefined && lastComparison.sessionId !== activeSessionId) return { ok: false };

  const session = await db
    .select()
    .from(insertionSessions)
    .where(eq(insertionSessions.id, lastComparison.sessionId))
    .get();
  if (!session || session.userId !== userId) return { ok: false };
  if (activeSessionId !== undefined && session.status !== "active") return { ok: false };

  // First-question pair: un-place both songs and reopen the question.
  if (session.pairSongId) {
    await db.batch([
      ...removeStatements(userId, listKey, session.targetSongId),
      ...removeStatements(userId, listKey, session.pairSongId),
      abandonActiveSessionsQuery(userId, listKey),
      db
        .update(insertionSessions)
        .set({ status: "active", completedAt: null, questionsAsked: 0 })
        .where(eq(insertionSessions.id, session.id)),
      db.delete(comparisons).where(eq(comparisons.id, lastComparison.id)),
    ]);
    safeRevalidate("/", "/list");
    return { ok: true };
  }

  if (session.status === "completed") {
    // Un-place the song and reopen its session (one atomic batch).
    await db.batch([
      ...removeStatements(userId, listKey, session.targetSongId),
      db
        .update(insertionSessions)
        .set({ status: "active", completedAt: null })
        .where(eq(insertionSessions.id, session.id)),
    ]);
  }

  await db.transaction(async (tx) => {
    await tx
      .update(insertionSessions)
      .set({ status: "abandoned", completedAt: new Date() })
      .where(
        and(
          eq(insertionSessions.userId, userId),
          eq(insertionSessions.listKey, listKey),
          eq(insertionSessions.status, "active"),
          sql`${insertionSessions.id} > ${session.id}`,
        ),
      )
      .run();

    await tx.delete(comparisons).where(eq(comparisons.id, lastComparison.id)).run();

    const remaining = await tx
      .select()
      .from(comparisons)
      .where(eq(comparisons.sessionId, session.id))
      .orderBy(asc(comparisons.id))
      .all();

    const nRow = await tx
      .select({ n: sql<number>`count(*)` })
      .from(rankings)
      .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey)))
      .get();
    const N = nRow?.n ?? 0;

    let low = 1;
    let high = N + 1;
    for (const c of remaining) {
      const targetWon = c.winnerSongId === session.targetSongId;
      const opponentId = targetWon ? c.loserSongId : c.winnerSongId;
      const opponentRow = await tx
        .select({ position: rankings.position })
        .from(rankings)
        .where(
          and(
            eq(rankings.userId, userId),
            eq(rankings.listKey, listKey),
            eq(rankings.songId, opponentId),
          ),
        )
        .get();
      if (!opponentRow) continue;
      if (targetWon) high = opponentRow.position;
      else low = opponentRow.position + 1;
    }

    await tx
      .update(insertionSessions)
      .set({ low, high, questionsAsked: remaining.length })
      .where(eq(insertionSessions.id, session.id))
      .run();
  });

  safeRevalidate("/", "/list");
  return { ok: true };
}

export async function hasUndoTarget(listKey: ListKey): Promise<boolean> {
  const userId = await getCurrentUserId();
  const last = await db
    .select({ id: comparisons.id })
    .from(comparisons)
    .where(and(eq(comparisons.userId, userId), eq(comparisons.listKey, listKey)))
    .orderBy(desc(comparisons.id))
    .limit(1)
    .get();
  return !!last;
}

// ── Search ──────────────────────────────────────────────────────────────

export type SearchResult = {
  /** stable React key */
  key: string;
  /** set for songs already in the database (curated, or ranked in this list) */
  songId: number | null;
  /** set for live Deezer results */
  deezerId: number | null;
  title: string;
  primaryArtist: string;
  album: string | null;
  artUrl: string | null;
  isFeature: boolean;
  hasPreview: boolean;
  /** Positions are only shown to signed-in accounts. */
  rank: number | null;
  ranked?: boolean;
};

export async function searchSongs(query: string): Promise<SearchResult[]> {
  const userId = await getCurrentUserId();
  const list = await getCurrentList();

  const [songs, ranks] = await Promise.all([
    getSongOptions(list, query),
    getSongRanks(userId, list),
  ]);
  return withRanks(songs, ranks);
}

// Switching artists in another tab changes the list cookie. A cached result
// must never start a comparison against that other list.
export async function pickSong(
  listKey: string, songId: number | null, deezerId: number | null, rerank: boolean,
) {
  const list = await getCurrentList();
  if (list.key !== listKey) return { error: "Your list changed. Refresh and try again." };
  let step: Step;
  if (songId && Number.isSafeInteger(songId) && songId > 0) {
    step = rerank ? await startRecompare(songId) : await startInsertion(songId);
  } else if (deezerId && Number.isSafeInteger(deezerId) && deezerId > 0) {
    step = await startInsertionFromDeezer(deezerId);
  } else {
    return { error: "That song is unavailable." };
  }
  return { count: step.kind === "done" && !rerank ? step.count : undefined };
}

// ── Artists & lists ─────────────────────────────────────────────────────

export async function searchArtistsAction(query: string): Promise<DeezerArtist[]> {
  return searchArtists(query);
}

// The user↔artist join: recorded when someone picks, switches to, or
// ranks in an artist's list (covers the default Eminem list for new users).
async function recordUserArtist(userId: string, artistId: number) {
  await db.insert(schema.userArtists).values({ userId, artistId }).onConflictDoNothing().run();
}

async function setListCookie(key: ListKey) {
  (await cookies()).set(LIST_COOKIE, key, listCookieOptions);
}

/** Start ranking an artist: saves the artist + user↔artist join, switches to it. */
export async function selectArtist(deezerArtistId: number): Promise<void> {
  const a = await getDeezerArtist(deezerArtistId);
  if (!a) throw new Error("Artist not found");
  // First pick for a new visitor starts their guest session.
  const userId = await getOrCreateViewerId();

  const [row] = await db
    .insert(schema.artists)
    .values({ deezerArtistId: a.id, name: a.name, pictureUrl: a.picture })
    .onConflictDoUpdate({
      target: schema.artists.deezerArtistId,
      set: { name: a.name, pictureUrl: a.picture },
    })
    .returning()
    .all();
  await recordUserArtist(userId, row.id);
  await setListCookie(artistListKey(row.id));

  safeRevalidate("/", "/list");
}

/** Switch to a list: an existing artist's list, or All. */
export async function selectList(rawKey: string): Promise<void> {
  const key = parseListKey(rawKey);
  if (!key) return;
  const userId = await getOrCreateViewerId();
  const artistId = artistIdOf(key);
  if (artistId !== null) {
    const exists = await db
      .select({ id: schema.artists.id })
      .from(schema.artists)
      .where(eq(schema.artists.id, artistId))
      .get();
    if (!exists) return;
    await recordUserArtist(userId, artistId);
  }
  await setListCookie(key);
  safeRevalidate("/", "/list");
}

/** Landing / artist pages: pick an artist and go straight to the first matchup. */
export async function selectArtistForm(formData: FormData): Promise<void> {
  const id = Number(formData.get("deezerArtistId"));
  if (!Number.isInteger(id) || id <= 0) redirect("/");
  await selectArtist(id);
  redirect("/");
}

// ── Page entry points ──────────────────────────────────────────────────

type CompareStep = Extract<Step, { kind: "compare" }>;

export async function getOrStartNextStep(): Promise<CompareStep | null> {
  const userId = await getCurrentUserId();
  const list = await getCurrentList();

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

async function getActiveStepIn(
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

async function getSessionStep(session: Session): Promise<CompareStep | null> {
  const { userId } = session;
  const listKey = listKeyOf(session);
  if (session.pairSongId) {
    const [target, pair] = await Promise.all([
      getSongById(session.targetSongId),
      getSongById(session.pairSongId),
    ]);
    if (!target || !pair) return null;
    if (isSameSong(target, pair)) return closeSession(session);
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

// ── Form wrappers ──────────────────────────────────────────────────────

export async function abandonAndNext(formData: FormData) {
  return cancelSession(Number(formData.get("sessionId")));
}

function finishComparison(step: Step) {
  safeRevalidate("/", "/list");
  return { ok: true, count: step.kind === "done" ? step.count : undefined };
}

export async function tooToughForm(formData: FormData) {
  return finishComparison(await tooToughChoice(Number(formData.get("sessionId")), Number(formData.get("opponentSongId"))));
}

export async function submitChoiceForm(formData: FormData) {
  return finishComparison(await submitChoice(
    Number(formData.get("sessionId")),
    Number(formData.get("opponentSongId")),
    formData.get("targetWon") === "true",
  ));
}

export async function skipOpponentForm(formData: FormData) {
  return finishComparison(await skipOpponent(Number(formData.get("sessionId")), Number(formData.get("opponentSongId"))));
}

export async function cancelSessionForm(formData: FormData): Promise<void> {
  await cancelSession(Number(formData.get("sessionId")));
  redirect("/list");
}

export async function recompareForm(formData: FormData): Promise<void> {
  await startRecompare(Number(formData.get("songId")));
  redirect("/");
}

export async function removeFromRankingForm(formData: FormData): Promise<void> {
  await removeSongFromRanking(Number(formData.get("songId")));
  safeRevalidate("/", "/list");
}
