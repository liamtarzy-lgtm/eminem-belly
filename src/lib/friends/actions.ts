"use server";

import { revalidatePath } from "next/cache";
import { parseListKey } from "@/lib/lists";
import { getViewer } from "@/lib/session";
import { acceptInvite, createInvite, removeFriend, revokeInvite } from "./data";
import { readInvite } from "./invitation";

// Check the rendered account as well as the current session. Never send or
// accept an invite for a different account after a sign-in change in another tab.
async function sameAccount(expectedId: string) {
  const viewer = await getViewer();
  return viewer && !viewer.isGuest && viewer.userId === expectedId ? viewer.userId : null;
}

export async function createInviteAction(accountId: string, key: string) {
  const senderId = await sameAccount(accountId);
  const listKey = typeof key === "string" && parseListKey(key);
  if (!senderId || !listKey) return null;
  const token = await createInvite(senderId, listKey);
  revalidatePath("/friends");
  return `/invite/${token}`;
}

export async function acceptInviteAction(
  accountId: string,
  senderId: string,
  key: string,
  ref: string,
) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return "signed-out";
  const token = await readInvite(ref);
  const listKey = typeof key === "string" && parseListKey(key);
  if (!token || !listKey || typeof senderId !== "string") return "invalid";
  const result = await acceptInvite(token, senderId, listKey, viewerId);
  if (result === "friends") revalidatePath("/friends");
  return result;
}

export async function removeFriendAction(accountId: string, friendId: string) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId || typeof friendId !== "string") return false;
  await removeFriend(viewerId, friendId);
  revalidatePath("/friends");
  return true;
}

export async function revokeInviteAction(accountId: string, inviteId: string) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId || typeof inviteId !== "string") return false;
  const revoked = await revokeInvite(viewerId, inviteId);
  revalidatePath("/friends");
  return revoked ? true : "unavailable";
}
