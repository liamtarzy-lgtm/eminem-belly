"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOrCreateViewerId, getViewer } from "@/lib/session";
import { lookupBook, storedBookId } from "@/lib/books/catalog";
import { bookMatchKey, isBookId } from "@/lib/books/identity";
import { lookupTitle } from "./catalog";
import {
  conflictsWithShow,
  getSavedScreenTitle,
  getScreenRanking,
  getScreenQueue,
  moveScreenTitle,
  startScreenRerank,
  placeScreenTitle,
  removeScreenTitle,
  replaceShow,
} from "./data";
import { inGenre, placement, withScreenRanks } from "./placement";
import { baseScreenId, isScreenId, seasonOptions } from "./seasons";
import { SCREEN_GENRES, type ScreenTitle } from "./types";

const screenId = z.string().refine((id) => isScreenId(id) || isBookId(id));

const target = z.object({
  kind: z.enum(["shows", "movies", "books"]),
  id: screenId,
  accountId: z.string().nullable(),
});

const changedAccount = { error: "Your account changed. Refresh before editing this ranking." };
const changedList = { error: "Your list changed. Please try again." };

const snapshot = z.object({
  expectedIds: z.array(screenId),
  expectedTies: z.array(z.uuid().nullable()),
});

function matchesList(ranking: ScreenTitle[], { expectedIds, expectedTies }: z.infer<typeof snapshot>) {
  return (
    ranking.length === expectedIds.length &&
    ranking.length === expectedTies.length &&
    ranking.every(
      (item, i) => item.id === expectedIds[i] && (item.tieGroup ?? null) === expectedTies[i],
    )
  );
}

const decision = target.extend({
  ...snapshot.shape,
  genre: z.enum(SCREEN_GENRES).nullable(),
  choices: z.array(z.union([z.boolean(), z.literal("tie")])).max(32),
});

export async function rankTitle(
  input: z.infer<typeof decision>,
): Promise<{ rank: number; tied: boolean } | { error: string }> {
  const parsed = decision.safeParse(input);
  if (!parsed.success) return { error: "Refresh the page and try the comparison again." };
  const { kind, id, genre, choices, expectedIds, expectedTies, accountId } = parsed.data;
  const viewer = await getViewer();
  if ((viewer && !viewer.isGuest ? viewer.userId : null) !== accountId) return changedAccount;
  const ranking = viewer ? await getScreenRanking(viewer.userId, kind) : [];
  if (!matchesList(ranking, parsed.data)) {
    revalidatePath(`/${kind}`);
    return { error: "Your list changed. Pick the title again to use the latest order." };
  }
  if (kind === "books" ? !isBookId(id) : !isScreenId(id)) return { error: "Invalid title." };
  if (kind === "movies" && baseScreenId(id) !== id) return { error: "Invalid movie." };
  if (kind === "books" && genre) return { error: "Books have one list across all genres." };
  const queued = viewer && kind === "shows" ? await getScreenQueue(viewer.userId, kind) : [];
  if (kind === "shows" && conflictsWithShow([...expectedIds, ...queued.map((item) => item.id)], id)) {
    return { error: "You already ranked this show. Edit it in your list to change seasons." };
  }
  let result;
  try {
    result = placement(ranking, genre, id, choices);
  } catch {
    return { error: "That comparison is no longer valid. Please start again." };
  }
  if (result.index === undefined) return { error: "Finish the comparison first." };

  // Shared titles and re-ranks already have verified metadata. Only a
  // title new to the app needs to reach the external catalog.
  const title =
    ranking.find((item) => item.id === id) ??
    (await getSavedScreenTitle(kind, id)) ??
    (kind === "books" ? await lookupBook(id) : await lookupTitle(kind, id));
  if (!title || title.id !== id || !inGenre(title, genre)) {
    if (kind === "books") return { error: "Couldn’t verify that book. Try searching again." };
    return { error: "Couldn’t verify that title. Try again or search in All genres." };
  }
  if (kind === "books" && !expectedIds.includes(id)) {
    const match = bookMatchKey([...ranking, title]);
    const key = match(title);
    if (ranking.some((item) => match(item) === key)) {
      return { error: "This book is already in your list. Open your list to rerank it." };
    }
  }
  const userId = await getOrCreateViewerId();
  const saved = await placeScreenTitle(
    userId,
    kind,
    kind === "books" && !expectedIds.includes(id) ? { ...title, id: storedBookId(title) } : title,
    result.index,
    expectedIds,
    expectedTies,
    result.tiedWith,
  );
  revalidatePath(`/${kind}`);
  return saved ? { rank: result.rank, tied: !!result.tiedWith } : changedList;
}

const move = target.extend({
  ...snapshot.shape,
  accountId: z.string(),
  toIndex: z.int().nonnegative(),
});

export async function moveRankedTitle(input: z.infer<typeof move>): Promise<{ error?: string }> {
  const parsed = move.safeParse(input);
  if (!parsed.success) return changedList;
  const { accountId, kind, id, toIndex, expectedIds, expectedTies } = parsed.data;
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest || viewer.userId !== accountId) return changedAccount;
  const saved = await moveScreenTitle(viewer.userId, kind, id, toIndex, expectedIds, expectedTies);
  if (!saved) return changedList;
  revalidatePath(`/${kind}`);
  return {};
}

const seasonChange = target.omit({ kind: true }).extend({
  ...snapshot.shape,
  seasonId: screenId,
});

export async function changeSeason(
  input: z.infer<typeof seasonChange>,
): Promise<{ rank: number } | { error: string }> {
  const parsed = seasonChange.safeParse(input);
  if (!parsed.success) return { error: "Please select a season again." };
  const { accountId, id, seasonId, expectedIds, expectedTies } = parsed.data;
  const viewer = await getViewer();
  if (!viewer || (viewer.isGuest ? null : viewer.userId) !== accountId) return changedAccount;
  if (id === seasonId || baseScreenId(id) !== baseScreenId(seasonId)) {
    return { error: "Choose a different season of the same show." };
  }
  const ranking = await getScreenRanking(viewer.userId, "shows");
  const index = expectedIds.indexOf(id);
  if (index < 0 || !matchesList(ranking, parsed.data)) {
    revalidatePath("/shows");
    return changedList;
  }
  const queued = await getScreenQueue(viewer.userId, "shows");
  if (conflictsWithShow([...expectedIds, ...queued.map((item) => item.id)], seasonId, id)) {
    return {
      error:
        seasonId === baseScreenId(id)
          ? "Remove the other seasons of this show before switching to the whole series."
          : "You already ranked that season.",
    };
  }
  // A saved show and the server's anthology guide are sufficient to change
  // seasons, even when the external title catalog is unavailable.
  const title = seasonOptions(ranking[index]).find((item) => item.id === seasonId);
  if (!title) return { error: "That season is unavailable." };
  const saved = await replaceShow(viewer.userId, id, title, expectedIds, expectedTies);
  revalidatePath("/shows");
  return saved ? { rank: withScreenRanks(ranking)[index].rank } : changedList;
}

export async function removeTitle(input: z.infer<typeof target>) {
  const parsed = target.safeParse(input);
  if (!parsed.success) return { error: "Invalid title." };
  const { kind, id, accountId } = parsed.data;
  if (kind === "books" ? !isBookId(id) : !isScreenId(id)) return { error: "Invalid title." };
  if (kind === "movies" && baseScreenId(id) !== id) return { error: "Invalid movie." };
  const viewer = await getViewer();
  if (!viewer || (viewer.isGuest ? null : viewer.userId) !== accountId) return changedAccount;
  await removeScreenTitle(viewer.userId, kind, id);
  revalidatePath(`/${kind}`);
}

const reset = target.omit({ id: true }).extend(snapshot.shape);

export async function rerankAllTitles(input: z.infer<typeof reset>) {
  const parsed = reset.safeParse(input);
  if (!parsed.success) return changedList;
  const { accountId, kind, expectedIds, expectedTies } = parsed.data;
  const viewer = await getViewer();
  if (!viewer || (viewer.isGuest ? null : viewer.userId) !== accountId) return changedAccount;
  const started = await startScreenRerank(viewer.userId, kind, expectedIds, expectedTies);
  revalidatePath(`/${kind}`);
  if (!started) return changedList;
}
