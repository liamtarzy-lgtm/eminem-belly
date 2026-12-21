import "server-only";
import { cookies } from "next/headers";

export const inviteCookie = (ref: string) => `friend_invite_${ref}`;

export function parseRequestRef(value: unknown) {
  return typeof value === "string" && /^[\w-]{12}$/.test(value) ? value : null;
}

export async function readInvite(ref: string) {
  if (!parseRequestRef(ref)) return null;
  return (await cookies()).get(inviteCookie(ref))?.value ?? null;
}
