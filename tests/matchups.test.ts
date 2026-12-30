import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";

test("shareable matchups and sender notifications", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const {
    createMatchupLink, getMatchup, getMatchupNotifications, getUnreadMatchups,
    recordMatchupAnswer, readMatchupAnswers,
  } = await import("@/lib/matchups/data");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));

  const alice = "private-alice";
  const bob = "private-bob";
  const cam = "private-cam";
  const nobody = { count: 0, latest: null };
  await db.insert(schema.songs).values([
    { id: 1, title: "First", primaryArtist: "Artist", eminemRole: "primary" },
    { id: 2, title: "Second", primaryArtist: "Artist", eminemRole: "primary" },
  ]);
  t.beforeEach(async () => {
    await db.delete(schema.users);
    await db.insert(schema.users).values([
      { id: alice, name: "Alice", email: "alice@example.org" },
      { id: bob, name: "Bob", email: "bob@example.org" },
      { id: cam, name: "cam@example.org", email: "cam@example.org" },
      { id: "guest_1", name: "Guest" },
      { id: "unclaimed" },
    ]);
  });

  async function link() {
    const token = await createMatchupLink(alice, "songs", "2", "1");
    assert.ok(token);
    assert.match(token, /^[\w-]{32}$/);
    return token;
  }

  await t.test("the link preserves the pair, omits account IDs and never votes on open", async () => {
    for (const id of ["guest_1", "unclaimed", "deleted"]) {
      assert.equal(await createMatchupLink(id, "songs", "1", "2"), null);
    }
    assert.equal(await createMatchupLink(alice, "songs", "1", "1"), null);
    assert.equal(await createMatchupLink(alice, "songs", "1", "3"), null);
    assert.equal(await createMatchupLink(alice, "invalid" as "songs", "1", "2"), null);
    const token = await link();
    assert.notEqual(token, await link());
    assert.equal(await getMatchup("bad-link", bob), null);
    assert.equal(await getMatchup("x".repeat(32), null), null);
    await db.update(schema.songs).set({ title: "Changed" }).where(eq(schema.songs.id, 2));
    const preview = await getMatchup(token, null);
    assert.ok(preview);
    assert.deepEqual(preview.items.map((i) => i.title), ["Second", "First"]);
    assert.deepEqual(preview, await getMatchup(token, bob));
    assert.equal(preview.sender, "Alice");
    assert.equal(preview.own, false);
    assert.equal(preview.answer, null);
    assert.ok(!JSON.stringify(preview).includes(alice));
    assert.equal((await getMatchup(token, alice))?.own, true);
    assert.deepEqual(await getUnreadMatchups(alice), nobody);
    await db.update(schema.songs).set({ title: "Second" }).where(eq(schema.songs.id, 2));
  });

  await t.test("one response per signed-in recipient even on retries, no self-vote or ranking changes", async () => {
    const token = await link();
    for (const id of [alice, "guest_1", "deleted", "unclaimed"]) {
      assert.equal(await recordMatchupAnswer(token, id, "left"), null);
    }
    assert.equal(await recordMatchupAnswer(token, bob, "invalid" as "left"), null);
    assert.equal(await recordMatchupAnswer("x".repeat(32), bob, "tie"), null);
    assert.deepEqual(await getUnreadMatchups(alice), nobody);
    const [one, two] = await Promise.all([
      recordMatchupAnswer(token, bob, "left"),
      recordMatchupAnswer(token, bob, "right"),
    ]);
    assert.ok(one && two && one.answer === two.answer);
    assert.notEqual(one.created, two.created, "only one tab may count a successful answer");
    assert.equal((await getMatchup(token, bob))?.answer, one.answer);
    assert.equal((await getMatchup(token, cam))?.answer, null);
    assert.equal((await getMatchup(token, null))?.answer, null);
    assert.deepEqual(await getMatchupNotifications(bob, token), []);
    assert.deepEqual(await getUnreadMatchups(bob), nobody);
    const replies = await getMatchupNotifications(alice);
    assert.equal(replies.length, 1);
    const [{ id, answeredAt }] = replies;
    assert.ok(answeredAt instanceof Date);
    assert.deepEqual(replies[0], {
      id, token, kind: "songs", name: "Bob", left: "Second", right: "First", choice: one.answer, answeredAt, unread: true,
    });
    assert.deepEqual(await getUnreadMatchups(alice), { count: 1, latest: { id, token, name: "Bob" } });
    assert.deepEqual(await recordMatchupAnswer(token, cam, "tie"), { answer: "tie", created: true });
    const summary = await getUnreadMatchups(alice);
    assert.equal(summary.count, 2);
    assert.equal(summary.latest?.name, "SongRanker user");
    assert.equal((await getMatchupNotifications(alice))[0].choice, "tie");
    for (const table of [schema.rankings, schema.comparisons, schema.friendships]) {
      assert.deepEqual(await db.select().from(table), []);
    }
  });

  await t.test("only the sender can read replies and clearing a batch never hides a later answer", async () => {
    const token = await link();
    const second = await link();
    await recordMatchupAnswer(token, bob, "right");
    const [reply] = await getMatchupNotifications(alice, token);
    await recordMatchupAnswer(second, bob, "tie");
    assert.equal(await readMatchupAnswers(bob, [reply.id]), false);
    assert.equal(await readMatchupAnswers(alice, []), false);
    assert.equal(await readMatchupAnswers(alice, [reply.id, -1]), false);
    assert.equal((await getUnreadMatchups(alice)).count, 2);
    assert.equal(await readMatchupAnswers(alice, [reply.id]), true);
    assert.deepEqual(await recordMatchupAnswer(token, bob, "tie"), { answer: "right", created: false });
    assert.deepEqual(await getMatchupNotifications(alice, token), [{ ...reply, unread: false }]);
    assert.equal((await getUnreadMatchups(alice)).count, 1);
    assert.equal((await getUnreadMatchups(alice)).latest?.token, second);
    await db.delete(schema.users).where(eq(schema.users.id, bob));
    assert.deepEqual(await getUnreadMatchups(alice), nobody);
    await db.delete(schema.users).where(eq(schema.users.id, alice));
    assert.equal(await getMatchup(token, null), null);
  });

  await t.test("remakes are distinguishable in notifications and the sender view stays in order", async () => {
    await db.insert(schema.screenTitles).values([
      { kind: "movies", id: "tt0054215", title: "Psycho", year: 1960, genres: [] },
      { kind: "movies", id: "tt0155975", title: "Psycho", year: 1998, genres: [] },
    ]);
    const token = await createMatchupLink(alice, "movies", "tt0054215", "tt0155975");
    assert.ok(token);
    await recordMatchupAnswer(token, bob, "left");
    await recordMatchupAnswer(token, cam, "right");
    const [latest, older] = await getMatchupNotifications(alice);
    assert.equal(latest.left, "Psycho (1960)");
    assert.equal(latest.right, "Psycho (1998)");
    await readMatchupAnswers(alice, [latest.id]);
    assert.equal((await getMatchupNotifications(alice))[0].id, older.id);
    assert.equal((await getMatchupNotifications(alice, token))[0].id, latest.id);
  });

  await t.test("older unread answers remain reachable beyond the first page", async () => {
    const token = await link();
    for (let i = 0; i < 31; i++) {
      const id = `reader-${i}`;
      await db.insert(schema.users).values({ id, name: id, email: `${id}@example.org` });
      await recordMatchupAnswer(token, id, "tie");
    }
    const page = await getMatchupNotifications(alice);
    assert.equal(page.length, 30);
    assert.equal(page[0].name, "reader-30");
    await readMatchupAnswers(alice, page.map((reply) => reply.id));
    const [oldest] = await getMatchupNotifications(alice);
    assert.equal(oldest.unread, true);
    assert.equal(oldest.name, "reader-0");
  });
});
