"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/session";
import { sameAccount } from "./account";
import { acceptInvite, createInvite, inviteListKey, openInvite, removeFriend, revokeInvite } from "./data";
import { readInvite } from "./invitation";

export async function createInviteAction(accountId: string, key: string) {
  const senderId = await sameAccount(accountId);
  const listKey = inviteListKey(key);
  if (!senderId || !listKey) return null;
  const token = await createInvite(senderId, listKey);
  revalidatePath("/friends");
  return `/invite/${token}`;
}

export async function openInviteAction(
  accountId: string | null,
  senderId: string,
  key: string,
  ref: string,
) {
  const viewer = await getViewer();
  const viewerId = viewer && !viewer.isGuest ? viewer.userId : null;
  const ticket = await readInvite(ref);
  const listKey = inviteListKey(key);
  if (accountId !== viewerId || !ticket || !listKey || typeof senderId !== "string") return false;
  const result = await openInvite(ticket, senderId, listKey, viewerId);
  if (result !== "friends" && result !== "available") return false;
  refresh();
  return true;
}

export async function acceptInviteAction(
  accountId: string,
  senderId: string,
  key: string,
  ref: string,
) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return "signed-out";
  const ticket = await readInvite(ref);
  const listKey = inviteListKey(key);
  if (!ticket || !listKey || typeof senderId !== "string") return "invalid";
  const result = await acceptInvite(ticket, senderId, listKey, viewerId);
  if (result === "friends" || result === "accepted") revalidatePath("/friends");
  return result;
}

export async function removeFriendAction(accountId: string, friendId: string) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId || typeof friendId !== "string") return false;
  await removeFriend(viewerId, friendId);
  revalidatePath("/friends", "layout");
  redirect("/friends");
}

export async function revokeInviteAction(accountId: string, inviteId: string) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId || typeof inviteId !== "string") return false;
  const revoked = await revokeInvite(viewerId, inviteId);
  revalidatePath("/friends");
  return revoked ? true : "unavailable";
}
