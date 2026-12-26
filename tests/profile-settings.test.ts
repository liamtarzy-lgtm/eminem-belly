import assert from "node:assert/strict";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import sharp from "sharp";

function settings(bio: string, avatar: string, photo?: File) {
  const form = new FormData();
  form.set("bio", bio);
  form.set("avatar", avatar);
  if (photo) form.set("photo", photo);
  return form;
}

test("profile settings and opt-in sharing", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const {
    profilePhotos, readProfileSettings, saveProfileSettings, setProfileSharing, sharedProfileOwner,
  } = await import("@/lib/friends/profile-settings");
  t.after(() => db.$client.close());

  // Start as an installation created before profile settings were available.
  const { userProfiles, ...legacy } = schema;
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(legacy),
  ));
  await db.insert(schema.users).values([
    { id: "me", name: "Me", image: "https://lh3.googleusercontent.com/old" },
    { id: "fan" }, { id: "other" }, { id: "upload" }, { id: "share" }, { id: "guest_123" },
  ]);

  await t.test("first save creates the missing table without changing sign-in identity", async () => {
    const tables = await db.$client.execute("SELECT name FROM sqlite_master WHERE name = 'user_profiles'");
    assert.equal(tables.rows.length, 0);
    assert.deepEqual(await saveProfileSettings("me", settings("  Top picks\n2026  ", "google")), { ok: true });
    assert.deepEqual(await readProfileSettings("me", true), {
      bio: "Top picks\n2026", avatar: "google", photo: null, shareToken: null,
    });
    const identity = await db.select({ name: schema.users.name, image: schema.users.image })
      .from(schema.users).where(eq(schema.users.id, "me")).get();
    assert.deepEqual(identity, { name: "Me", image: "https://lh3.googleusercontent.com/old" });
    assert.equal(await readProfileSettings("other", false), undefined);
    assert.deepEqual(await profilePhotos([]), new Map());
    assert.deepEqual(await profilePhotos(["me", "other"]), new Map());
  });

  await t.test("rejects invalid edits atomically and allows a full-length or cleared bio", async () => {
    const bio = "x".repeat(300);
    assert.deepEqual(await saveProfileSettings("me", settings(bio, "initials")), { ok: true });
    const missingAvatar = settings("changed", "google");
    missingAvatar.delete("avatar");
    const nonTextBio = settings("", "google");
    nonTextBio.set("bio", new File(["text"], "bio.txt"));
    for (const form of [
      new FormData(), missingAvatar, nonTextBio, settings(bio + "x", "google"),
      settings("nul\0byte", "google"), settings("changed", "https://example.org/image"),
      settings("changed", "a:01"), settings("changed", "upload"),
    ]) {
      assert.ok((await saveProfileSettings("me", form)).error);
    }
    assert.deepEqual(await readProfileSettings("me", true), {
      bio, avatar: "initials", photo: null, shareToken: null,
    });
    assert.deepEqual(await profilePhotos(["me", "other"]), new Map([["me", null]]));
    assert.deepEqual(await saveProfileSettings("me", settings("   ", "initials")), { ok: true });
    assert.equal((await readProfileSettings("me", true))?.bio, "");
  });

  await t.test("artist images require a ranked list and an available HTTPS catalog image", async () => {
    const pictureUrl = "https://example.org/artist.jpg";
    await db.insert(schema.artists).values([
      { id: 1, name: "One", deezerArtistId: 1, pictureUrl },
      { id: 2, name: "Two", deezerArtistId: 2, pictureUrl },
      { id: 3, name: "Three", deezerArtistId: 3 },
      { id: 4, name: "Four", deezerArtistId: 4, pictureUrl: "http://example.org/four.jpg" },
    ]);
    await db.insert(schema.songs).values({ id: 1, title: "Song", primaryArtist: "One", eminemRole: "primary" });
    await db.insert(schema.rankings).values([
      ...["a:1", "a:3", "a:4", "all"].map((listKey) => ({ userId: "fan", listKey, position: 1, songId: 1 })),
      { userId: "other", listKey: "a:2", position: 1, songId: 1 },
    ]);
    await db.insert(schema.userArtists).values({ userId: "fan", artistId: 2 });
    for (const avatar of ["a:2", "a:3", "a:4", "a:999", "all"]) {
      assert.ok((await saveProfileSettings("fan", settings("fan", avatar))).error);
    }
    const form = settings("fan", "a:1");
    form.set("photo", "https://example.org/submitted.jpg");
    assert.deepEqual(await saveProfileSettings("fan", form), { ok: true });
    assert.deepEqual(await profilePhotos(["fan", "other"]), new Map([["fan", pictureUrl]]));
    await db.delete(schema.rankings).where(and(
      eq(schema.rankings.userId, "fan"), eq(schema.rankings.listKey, "a:1"),
    ));
    assert.deepEqual(await saveProfileSettings("fan", settings("updated", "a:1")), { ok: true });
    assert.equal((await readProfileSettings("fan", true))?.photo, pictureUrl);
    assert.deepEqual(await saveProfileSettings("fan", settings("updated", "google")), { ok: true });
    assert.equal((await readProfileSettings("fan", true))?.photo, null);
    assert.ok((await saveProfileSettings("fan", settings("updated", "a:1"))).error);
  });

  await t.test("bio edits preserve an upload, bad replacements fail, and initials clear it", async () => {
    const bytes = await sharp({
      create: { width: 320, height: 320, channels: 3, background: "orange" },
    }).jpeg().toBuffer();
    const file = new File([new Uint8Array(bytes)], "profile.jpg", { type: "image/jpeg" });
    assert.deepEqual(await saveProfileSettings("upload", settings("new", "upload", file)), { ok: true });
    const photo = (await readProfileSettings("upload", true))?.photo;
    assert.ok(photo?.startsWith("data:image/webp;base64,"));
    assert.deepEqual(await saveProfileSettings("upload", settings("edited", "upload")), { ok: true });
    const bad = new File(["not a photo"], "profile.jpg", { type: "image/jpeg" });
    assert.ok((await saveProfileSettings("upload", settings("bad", "upload", bad))).error);
    assert.deepEqual(await readProfileSettings("upload", false), {
      bio: "edited", avatar: "upload", photo, shareToken: null,
    });
    assert.deepEqual(await profilePhotos(["upload"]), new Map([["upload", photo]]));
    assert.deepEqual(await saveProfileSettings("upload", settings("edited", "initials")), { ok: true });
    assert.equal((await readProfileSettings("upload", true))?.photo, null);
    assert.deepEqual(await profilePhotos(["upload"]), new Map([["upload", null]]));
    assert.ok((await saveProfileSettings("upload", settings("edited", "upload"))).error);
  });

  await t.test("sharing stays stable through copies and edits, then revokes and regenerates", async () => {
    const [first, second] = await Promise.all([setProfileSharing("share", true), setProfileSharing("share", true)]);
    assert.ok(first);
    assert.match(first, /^[\w-]{32}$/);
    assert.equal(second, first);
    assert.equal(await sharedProfileOwner(first), "share");
    assert.deepEqual(await saveProfileSettings("share", settings("Visible", "initials")), { ok: true });
    assert.equal(await setProfileSharing("share", true), first);
    assert.equal((await readProfileSettings("share", true))?.shareToken, first);
    assert.deepEqual(await readProfileSettings("share", false), {
      bio: "Visible", avatar: "initials", photo: null, shareToken: null,
    });
    assert.equal(await setProfileSharing("share", false), null);
    assert.equal(await sharedProfileOwner(first), null);
    assert.deepEqual(await readProfileSettings("share", true), {
      bio: "Visible", avatar: "initials", photo: null, shareToken: null,
    });
    const next = await setProfileSharing("share", true);
    assert.ok(next);
    assert.notEqual(next, first);
    assert.equal(await sharedProfileOwner(next), "share");
    assert.equal(await sharedProfileOwner(first), null);
  });

  await t.test("unknown, malformed and guest tokens cannot reveal an owner", async () => {
    const guestToken = "g".repeat(32);
    await db.insert(userProfiles).values([
      { userId: "guest_123", shareToken: guestToken },
      { userId: "other", shareToken: "short" },
    ]);
    for (const token of ["", "short", "x".repeat(33), "/".repeat(32), "x".repeat(32), guestToken]) {
      assert.equal(await sharedProfileOwner(token), null);
    }
  });
});
