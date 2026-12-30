"use server";

import { refresh, revalidatePath } from "next/cache";
import { sameAccount } from "@/lib/friends/account";
import type { MatchupKind } from "./types";
import { createMatchupLink, readMatchupAnswers, recordMatchupAnswer, type MatchupChoice } from "./data";

export async function createMatchup(
  accountId: string, kind: MatchupKind, leftId: string, rightId: string,
): Promise<{ path: string } | { error: string }> {
  const senderId = await sameAccount(accountId);
  if (!senderId) return { error: "Your account changed. Refresh the page before sharing." };
  const token = await createMatchupLink(senderId, kind, leftId, rightId);
  return token
    ? { path: `/matchup/${token}` }
    : { error: "Couldn’t verify these two choices. Refresh the page and try again." };
}

export async function answerMatchup(
  accountId: string, token: string, choice: MatchupChoice,
) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return { error: "Your account changed. Refresh the page before answering." } as const;
  const result = await recordMatchupAnswer(token, viewerId, choice);
  if (!result) return { error: "This matchup is no longer available." } as const;
  revalidatePath(`/matchup/${token}`);
  return { ...result, error: undefined } as const;
}

export async function markMatchupsRead(accountId: string, ids: number[]) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return false;
  const changed = await readMatchupAnswers(viewerId, ids);
  revalidatePath("/friends");
  refresh();
  return changed;
}
