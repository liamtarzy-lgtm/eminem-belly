import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { findInvite } from "@/lib/friends/data";
import { inviteCookie } from "@/lib/friends/invitation";
import { rankingPath } from "@/lib/friends/links";
import { screenSharePath } from "@/lib/friends/screen-share";
import { isScreenKind } from "@/lib/screen/types";

// Keep the one-use secret out of the rendered page, analytics, Google sign-in
// and any ranking URL someone copies from their browser. GET previews don't
// reserve invites. The first visible page to POST reserves its browser key.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await findInvite(token);
  const path = !invite
    ? "/invite"
    : isScreenKind(invite.listKey)
      ? screenSharePath(invite.senderId, invite.listKey)
      : rankingPath(invite.senderId, invite.listKey);
  const url = new URL(path, req.url);
  const ref = token.slice(-12);
  if (invite) url.searchParams.set("request", ref);
  // A relative redirect preserves the host the recipient opened, even behind
  // a proxy. The path-scoped cookie must be read on that same host.
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: url.pathname + url.search },
  });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex");
  // Never overwrite the winning browser's cookie on a return visit.
  if (invite?.canOpen) {
    const browserKey = randomBytes(32).toString("base64url");
    response.cookies.set(inviteCookie(ref), `${token}.${browserKey}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: url.pathname,
      maxAge: 7 * 24 * 60 * 60,
    });
  }
  return response;
}
