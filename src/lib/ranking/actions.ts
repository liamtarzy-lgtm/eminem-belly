"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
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
  LIST_COOKIE,
  listCookieOptions,
  artistIdOf,
  artistListKey,
  getCurrentList,
  parseListKey,
  type ListInfo,
  type ListKey,
} from "@/lib/lists";
import { ensureSong } from "./candidates";
import { getSongOptions, getSongRanks } from "./catalog";
import { resolveSharedSong, type SharedSongRequest } from "./shared";
import { moveSongInList, reorderSong, placePickedSong, placeQueuedSong, type SongReorder } from "./reorder";
import { dequeueSongs, nextQueuedSong, resetSongList } from "./rerank";
import { findSameSong, getListSongs } from "./same-song";
import { pickSchema, resolvePick, type SongDestination } from "./pick";
import { getActiveSession, getSongById } from "./queries";
import {
  answerIn, getActiveStepIn, getOrStartNextStepIn, getSessionStep, latestComparisonId,
  recordUserArtist, removeStatements, safeRevalidate, skipOpponentIn, startInsertionIn, undoLastIn,
  type CompareStep, type Song, type Step,
} from "./engine";

export type { Song, Step } from "./engine";

const { insertionSessions } = schema;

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
  return answerIn(await getCurrentUserId(), sessionId, opponentSongId, targetWon ? "win" : "lose");
}

export async function skipOpponent(
  sessionId: number,
  opponentSongId: number,
): Promise<Step> {
  return skipOpponentIn(await getCurrentUserId(), await getCurrentList(), sessionId, opponentSongId);
}

export async function tooToughChoice(
  sessionId: number,
  opponentSongId: number,
): Promise<Step> {
  return answerIn(await getCurrentUserId(), sessionId, opponentSongId, "tie");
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

export async function hasUndoTarget(listKey: ListKey): Promise<boolean> {
  return !!await latestComparisonId(await getCurrentUserId(), listKey);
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

export async function getOrStartNextStep(): Promise<CompareStep | null> {
  return getOrStartNextStepIn(await getCurrentUserId(), await getCurrentList());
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
