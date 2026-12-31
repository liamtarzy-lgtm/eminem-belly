import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";

test("an answered song matchup leads into the recipient’s own artist rankings", async t => {
  const dir = await mkdtemp(join(tmpdir(), "matchup-songs-"));
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(async () => {
    db.$client.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { createMatchupLink, getMatchup, recordMatchupAnswer } = await import("@/lib/matchups/data");
  const { getMatchupArtists } = await import("@/lib/matchups/song-followup");
  const { resolvePick } = await import("@/lib/ranking/pick");
  const { getRanking } = await import("@/lib/ranking/queries");
  const { placePickedSong } = await import("@/lib/ranking/reorder");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema),
  ));
  const sender = "sender", viewer = "responder";
  await db.insert(schema.users).values([sender, viewer].map(id => ({ id, email: id + "@example.org" })));
  await db.insert(schema.artists).values([
    { id: 1, name: "First", deezerArtistId: 13 },
    { id: 2, name: "Second", deezerArtistId: 42 },
  ]);
  await db.insert(schema.songs).values([1, 2, 3, 4, 5, 6].map(id => ({
    id, title: "Song " + id, primaryArtist: id === 5 ? "Second" : id === 6 ? "Unknown" : "First",
    catalogArtistId: id < 5 ? 1 : null, eminemRole: "primary" as const,
  })));
  await db.insert(schema.rankings).values([
    { userId: sender, listKey: "a:2", songId: 5, position: 1 },
    { userId: viewer, listKey: "all", songId: 5, position: 1 },
    { userId: viewer, listKey: "a:1", songId: 1, position: 1 },
    { userId: viewer, listKey: "a:1", songId: 2, position: 2 },
  ]);

  async function answerPair(left: string, right: string, answer: "left" | "right" | "tie") {
    const token = await createMatchupLink(sender, "songs", left, right);
    assert.ok(token);
    await recordMatchupAnswer(token, viewer, answer);
    const match = await getMatchup(token, viewer);
    assert.ok(match?.answer);
    const { items, answer: choice } = match;
    return () => getMatchupArtists(viewer, items, choice);
  }

  await t.test("picks come first, ties retain both options and existing placements are excluded", async () => {
    const right = await answerPair("3", "4", "right");
    const tie = await answerPair("3", "4", "tie");
    const existing = await answerPair("1", "2", "left");
    assert.deepEqual((await right()).map(a => a.unranked.map(s => s.songId)), [[4, 3]]);
    assert.deepEqual((await tie()).map(a => a.unranked.map(s => s.songId)), [[3, 4]]);
    assert.deepEqual(await existing(), [{ name: "First", listKey: "a:1", started: true, unranked: [] }]);
  });

  await t.test("ranking is opt-in, compares with the correct peers and refreshes the remaining actions", async () => {
    const followup = await answerPair("1", "3", "left");
    const [artist] = await followup();
    assert.equal(artist.started, true);
    assert.deepEqual(artist.unranked.map(song => song.songId), [3]);
    const selected = await resolvePick({
      accountId: viewer, songId: artist.unranked[0].songId, deezerId: null, destination: { kind: "artist" },
    }, null);
    assert.ok(selected);
    assert.equal(selected.list.key, artist.listKey);
    const compare = await placePickedSong(viewer, selected.list.key, selected.song.id, { choices: [] });
    assert.equal(compare.kind, "compare");
    assert.equal(compare.opponent.id, 2);
    const order = async () => (await getRanking(viewer, selected.list.key)).map(row => row.song.id);
    assert.deepEqual(await order(), [1, 2]);
    const saved = await placePickedSong(viewer, selected.list.key, selected.song.id, {
      ...compare.reorder, choices: ["opponent"],
    });
    assert.equal(saved.kind, "ranked");
    assert.deepEqual(await order(), [1, 2, 3]);
    assert.deepEqual((await followup())[0].unranked, []);
  });

  await t.test("other users and overall placements do not count as artist rankings", async () => {
    const followup = await answerPair("4", "5", "right");
    const [fresh, existing] = await followup();
    assert.equal(existing.started, true);
    assert.equal(fresh.listKey, "a:2");
    assert.equal(fresh.started, false);
    assert.deepEqual(await getRanking(viewer, "a:2"), []);
    assert.deepEqual(await placePickedSong(viewer, fresh.listKey, fresh.unranked[0].songId, { choices: [] }),
      { kind: "ranked", count: 1 });
    assert.deepEqual((await followup())[0], { name: "Second", listKey: "a:2", started: true, unranked: [] });
  });

  await t.test("unknown artists stay read-only and deleted recordings leave the other option intact", async () => {
    const followup = await answerPair("6", "4", "left");
    const [unknown] = await followup();
    assert.equal(unknown.listKey, null);
    assert.equal(unknown.started, false);
    assert.equal((await db.select().from(schema.artists)).length, 2);
    await db.delete(schema.songs).where(eq(schema.songs.id, 6));
    assert.deepEqual((await followup()).map(a => a.name), ["First"]);
  });
});
