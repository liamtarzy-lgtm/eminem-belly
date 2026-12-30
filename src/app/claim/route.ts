import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { claimGuest } from "@/lib/guest";
import { GUEST_COOKIE, parseGuestId } from "@/lib/session";
import { signInReturnPath } from "@/lib/site";
import { analyticsEnabled } from "@/lib/analytics/events";

// Landing spot after sign-in: hand the guest's rankings to the account,
// drop the guest cookie, and carry on to where they were going.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = signInReturnPath(url.searchParams.get("next"));

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.redirect(new URL("/sign-in", url));

  const jar = await cookies();
  const guestId = parseGuestId(jar.get(GUEST_COOKIE)?.value);
  let moved = 0;
  if (guestId) {
    moved = await claimGuest(guestId, userId);
    jar.delete(GUEST_COOKIE);
  }
  // Stay on the browser's host even if the server sees a different one.
  // Both the sign-in session and the invite cookie are host-specific.
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: next ?? (moved > 0 ? "/list" : "/"),
      "Cache-Control": "private, no-store",
    },
  });
  if (analyticsEnabled() && url.searchParams.get("login") === "1") {
    response.cookies.set("sr_login", "1", {
      path: "/", maxAge: 60, sameSite: "lax", secure: url.protocol === "https:",
    });
  }
  return response;
}
