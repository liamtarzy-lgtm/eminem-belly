import "server-only";
import { cookies } from "next/headers";
import type { InviteTicket } from "./data";

export const inviteCookie = (ref: string) => `friend_invite_${ref}`;

export function parseRequestRef(value: unknown) {
  return typeof value === "string" && /^[\w-]{12}$/.test(value) ? value : null;
}

export function parseInviteCookie(ref: string, value?: string): InviteTicket | null {
  if (!parseRequestRef(ref) || !value) return null;
  const [token, browserKey] = value.split(".");
  if (!token.endsWith(ref) || !browserKey) return null;
  return { token, browserKey };
}

export async function readInvite(ref: string) {
  if (!parseRequestRef(ref)) return null;
  return parseInviteCookie(ref, (await cookies()).get(inviteCookie(ref))?.value);
}
