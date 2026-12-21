import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";

// An account ID is already visible in song links. Bind each public screen
// link to one account and one category, independently of friend invitation
// tokens. Rotating AUTH_SECRET also invalidates these links.
function signature(userId: string, kind: ScreenKind) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Configure AUTH_SECRET to share rankings.");
  return createHmac("sha256", secret)
    .update(`songranker:screen-share:v1:${kind}:${userId}`)
    .digest("base64url");
}

// Only issue this from the signed-in owner's list or a verified invitation.
export function screenSharePath(userId: string, kind: ScreenKind) {
  if (!userId || userId.startsWith("guest_") || !isScreenKind(kind)) {
    throw new Error("Invalid account or list.");
  }
  return `/share/${encodeURIComponent(userId)}/${kind}/${signature(userId, kind)}`;
}

export function validScreenShare(userId: string, kind: string, key: string): kind is ScreenKind {
  if (!userId || userId.startsWith("guest_") || !isScreenKind(kind) || !/^[\w-]{43}$/.test(key)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(key), Buffer.from(signature(userId, kind)));
}
