"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOrCreateViewerId, getViewer } from "@/lib/session";
import { lookupTitle } from "./catalog";
import { getScreenRanking, placeScreenTitle, removeScreenTitle } from "./data";
import { inGenre, placement } from "./placement";
import { SCREEN_GENRES } from "./types";

const target = z.object({
  kind: z.enum(["shows", "movies"]),
  id: z.string().regex(/^tt\d{7,10}$/),
  accountId: z.string().nullable(),
});

const changedAccount = { error: "Your account changed. Refresh before editing this ranking." };

const decision = target.extend({
  genre: z.enum(SCREEN_GENRES).nullable(),
  choices: z.array(z.boolean()).max(32),
  expectedIds: z.array(target.shape.id),
});

export async function rankTitle(input: z.infer<typeof decision>) {
  const { kind, id, genre, choices, expectedIds, accountId } = decision.parse(input);
  const viewer = await getViewer();
  if ((viewer && !viewer.isGuest ? viewer.userId : null) !== accountId) return changedAccount;
  const ranking = viewer ? await getScreenRanking(viewer.userId, kind) : [];
  if (ranking.length !== expectedIds.length || ranking.some((item, i) => item.id !== expectedIds[i])) {
    revalidatePath(`/${kind}`);
    return { error: "Your list changed. Pick the title again to use the latest order." };
  }
  const result = placement(ranking, genre, id, choices);
  if (result.index === undefined) return { error: "Finish the comparison first." };

  // Never persist client-supplied metadata. Re-ranking works even when the
  // external catalog is unavailable. Browsing never creates a guest account.
  const title = ranking.find((item) => item.id === id) ?? (await lookupTitle(kind, id));
  if (!title || !inGenre(title, genre)) {
    return { error: "Couldn’t verify that title. Try again or search in All genres." };
  }
  const userId = await getOrCreateViewerId();
  const saved = await placeScreenTitle(userId, kind, title, result.index, expectedIds);
  revalidatePath(`/${kind}`);
  return saved ? { rank: result.rank } : { error: "Your list changed. Please try again." };
}

export async function removeTitle(input: z.infer<typeof target>) {
  const { kind, id, accountId } = target.parse(input);
  const viewer = await getViewer();
  if (!viewer || (viewer.isGuest ? null : viewer.userId) !== accountId) return changedAccount;
  await removeScreenTitle(viewer.userId, kind, id);
  revalidatePath(`/${kind}`);
}
