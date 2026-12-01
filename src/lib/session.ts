import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db, schema } from "@/db";

// Visitors can rank before signing in. A guest is a users row with no
// email whose id lives in a cookie; signing in moves the guest's rankings
// onto the real account (see lib/guest.ts + /claim).
//
// Guest ids carry a "guest_" prefix and real account ids never do, so a
// forged cookie can't point at a real account (whose id is public in share
// links).
export const GUEST_COOKIE = "guest";
const GUEST_ID = /^guest_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseGuestId(raw: string | undefined | null): string | null {
  return raw && GUEST_ID.test(raw) ? raw : null;
}

export type Viewer = { userId: string; isGuest: boolean };

/** Who's looking: a signed-in account, a guest mid-ranking, or nobody yet. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth();
  if (session?.user?.id) return { userId: session.user.id, isGuest: false };
  const guestId = parseGuestId((await cookies()).get(GUEST_COOKIE)?.value);
  return guestId ? { userId: guestId, isGuest: true } : null;
});

/** Account or guest id. Visitors who haven't picked an artist go to the landing page. */
export async function getCurrentUserId(): Promise<string> {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  return viewer.userId;
}

/**
 * Like getCurrentUserId, but starts a guest for a first-time visitor.
 * Sets a cookie, so only call it from a server action or route handler.
 */
export async function getOrCreateViewerId(): Promise<string> {
  const viewer = await getViewer();
  if (viewer) {
    if (viewer.isGuest) {
      // Re-create the row if it's gone (cookie outlived it).
      await db.insert(schema.users).values({ id: viewer.userId }).onConflictDoNothing().run();
    }
    return viewer.userId;
  }
  const id = `guest_${crypto.randomUUID()}`;
  await db.insert(schema.users).values({ id }).run();
  (await cookies()).set(GUEST_COOKIE, id, {
    path: "/",
    maxAge: 60 * 60 * 24 * 90,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
  return id;
}

/** For things only an account can do (saving, viewing your list). */
export async function requireAccountId(from = "/"): Promise<string> {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) {
    redirect(from === "/" ? "/sign-in" : `/sign-in?from=${encodeURIComponent(from)}`);
  }
  return viewer.userId;
}

export async function getOptionalSession() {
  return auth();
}

// Email allowlist for admin-only routes (segment editor, etc.).
// Override with comma-separated ADMIN_EMAILS env var if you want.
const DEFAULT_ADMINS = ["liamtarzy@gmail.com"];

function adminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS;
  if (!raw) return DEFAULT_ADMINS;
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export async function requireAdmin() {
  const session = await auth();
  const email = session?.user?.email?.toLowerCase();
  if (!email || !adminEmails().includes(email)) redirect("/");
  return session!;
}

export async function isAdmin(): Promise<boolean> {
  const session = await auth();
  const email = session?.user?.email?.toLowerCase();
  return !!email && adminEmails().includes(email);
}
