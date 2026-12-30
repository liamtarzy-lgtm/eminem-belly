import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { visibleToFriends } from "./visibility";

const { userProfiles: profiles, artists, rankings } = schema;

// Existing installations can start using profiles without changing the users
// table. Only create the missing table, and retry the original operation once.
async function withProfiles<T>(query: () => Promise<T>) {
  try {
    return await query();
  } catch (error) {
    const cause = error instanceof Error ? error.cause ?? error : error;
    if (!(cause instanceof Error) || !/no such table: (?:main\.)?user_profiles\b/i.test(cause.message)) {
      throw error;
    }
    await db.run(sql`CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bio TEXT NOT NULL DEFAULT '',
      avatar TEXT NOT NULL DEFAULT 'google',
      photo TEXT,
      share_token TEXT UNIQUE
    )`);
    return query();
  }
}

// Call only for the owner, confirmed friends, or a validated profile link.
// A null override means the person explicitly selected their initial.
export async function profilePhotos(ids: string[]) {
  if (!ids.length) return new Map<string, string | null>();
  const rows = await withProfiles(() => db.select({
    id: profiles.userId, avatar: profiles.avatar, photo: profiles.photo,
  }).from(profiles).where(inArray(profiles.userId, ids)).all());
  return new Map(rows.filter((row) => row.avatar !== "google").map((row) => [row.id, row.photo]));
}

export function readProfileSettings(userId: string, own: boolean) {
  return withProfiles(() => db.select({
    bio: profiles.bio, avatar: profiles.avatar, photo: profiles.photo,
    shareToken: own ? profiles.shareToken : sql<null>`NULL`,
  }).from(profiles).where(eq(profiles.userId, userId)).get());
}

export async function saveProfileSettings(userId: string, form: FormData) {
  const raw = form.get("bio");
  const avatar = form.get("avatar");
  if (typeof raw !== "string" || raw.length > 300 || raw.includes("\0")) {
    return { error: "Keep your bio to 300 characters or fewer." };
  }
  const bio = raw.trim();
  if (typeof avatar !== "string") return { error: "Choose a profile picture." };
  let photo: string | null = null;
  if (avatar === "upload") {
    const file = form.get("photo");
    if (file instanceof File) {
      const { normalizeProfilePhoto } = await import("./profile-photo");
      photo = await normalizeProfilePhoto(file);
    } else {
      const current = await readProfileSettings(userId, true);
      if (current?.avatar === "upload") photo = current.photo;
    }
    if (!photo) return { error: "Couldn’t read that photo. Try another image." };
  } else if (/^a:[1-9]\d{0,14}$/.test(avatar)) {
    // Only the artist key crosses the client boundary. Resolve the image from
    // a ranked artist, never a URL supplied by a browser.
    const row = await db.select({ url: artists.pictureUrl }).from(artists)
      .innerJoin(rankings, eq(rankings.listKey, avatar))
      .where(and(eq(artists.id, Number(avatar.slice(2))), eq(rankings.userId, userId)))
      .limit(1).get();
    if (row?.url?.startsWith("https://")) photo = row.url;
    else {
      const current = await readProfileSettings(userId, true);
      if (current?.avatar === avatar) photo = current.photo;
    }
    if (!photo) return { error: "That artist photo is unavailable. Choose another picture." };
  } else if (avatar !== "google" && avatar !== "initials") {
    return { error: "Choose a profile picture." };
  }
  const values = { bio, avatar, photo };
  await withProfiles(() => db.insert(profiles).values({ userId, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values }).run());
  return { ok: true as const };
}

export async function setProfileSharing(userId: string, enabled: boolean) {
  if (!enabled) {
    await withProfiles(() => db.update(profiles).set({ shareToken: null })
      .where(eq(profiles.userId, userId)).run());
    return null;
  }
  // Retries and simultaneous copies must keep the existing link working.
  const token = randomBytes(24).toString("base64url");
  const row = await withProfiles(() => db.insert(profiles).values({ userId, shareToken: token })
    .onConflictDoUpdate({ target: profiles.userId, set: {
      shareToken: sql`coalesce(${profiles.shareToken}, excluded.share_token)`,
    } }).returning({ token: profiles.shareToken }).get());
  return row.token;
}

export async function sharedProfileOwner(token: string) {
  if (!/^[\w-]{32}$/.test(token)) return null;
  const row = await withProfiles(() => db.select({ userId: profiles.userId }).from(profiles)
    .where(and(eq(profiles.shareToken, token), visibleToFriends(profiles.userId))).get());
  return row && !row.userId.startsWith("guest_") ? row.userId : null;
}
