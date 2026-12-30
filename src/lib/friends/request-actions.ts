"use server";

import { revalidatePath } from "next/cache";
import { sameAccount } from "./account";
import {
  respondToRequest,
  searchPeople,
  sendFriendRequest,
  type RequestDecision,
  type RequestTarget,
} from "./requests";

export async function searchPeopleAction(accountId: string, query: string) {
  const viewerId = await sameAccount(accountId);
  return viewerId ? searchPeople(viewerId, query) : null;
}

function refreshRequests() {
  revalidatePath("/friends");
  revalidatePath("/share/[userId]", "layout");
  revalidatePath("/p/[token]", "page");
  revalidatePath("/u/[userId]", "layout");
}

export async function sendFriendRequestAction(accountId: string, target: RequestTarget) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return "signed-out";
  const status = await sendFriendRequest(viewerId, target);
  refreshRequests();
  return status;
}

export async function respondToRequestAction(
  accountId: string,
  requestId: string,
  decision: RequestDecision,
) {
  const viewerId = await sameAccount(accountId);
  if (!viewerId) return "signed-out";
  const updated = await respondToRequest(viewerId, requestId, decision);
  refreshRequests();
  return updated ? "success" : "invalid";
}
