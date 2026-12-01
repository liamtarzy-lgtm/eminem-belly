import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { claimGuest } from "@/lib/guest";
import { GUEST_COOKIE, parseGuestId } from "@/lib/session";

// Landing spot after sign-in: hand the guest's rankings to the account,
// drop the guest cookie, and carry on to where they were going.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawNext = url.searchParams.get("next");
  const next = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : null;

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
  // Fresh from ranking as a guest → show them the list they just saved.
  return NextResponse.redirect(new URL(next ?? (moved > 0 ? "/list" : "/"), url));
}
