import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { GET as analyticsFrame } from "@/app/api/analytics/frame/route";
import { activitySchema, claimActivity, recordActivity } from "@/lib/analytics/activity";
import { activityFor, events, pagePath, safeFields, signInContext } from "@/lib/analytics/events";
import { socialReport } from "@/lib/analytics/report";
import { track, trackPlacement, trackUnreadReply } from "@/lib/analytics";

test("analytics only accepts product labels, never names, queries, choices or link secrets", () => {
  assert.equal(new Set(events).size, events.length);
  for (const name of events) assert.match(name, /^[a-z][a-z0-9_]{0,39}$/);
  for (const [path, expected] of [
    ["/share/owner", "/share/songs"], ["/share/owner/movies/private", "/share/movies"],
    ["/p/private", "/profile"], ["/u/account/books", "/share/books"],
    ["/friends/owner", "/profile"], ["/rank/artist", "/rank"],
    ["/matchup/private", "/matchup"], ["/never-send-me", "/other"],
  ]) assert.equal(pagePath(path), expected);
  const fields = { kind: "songs", source: "invite", userId: "person", token: "secret", choice: "left",
    view: "name", reason: "error message", method: "email", milestone: 999 };
  assert.deepEqual(safeFields(fields as never), { kind: "songs", surface: "invite" });
  assert.deepEqual(signInContext("/list?view=tiers"), { kind: "songs", source: "list" });
  assert.deepEqual(signInContext("/matchup/secret"), { source: "matchup" });
  assert.equal(activityFor("matchup_reply_revisited"), null);
  assert.equal(activityFor("share_completed"), null);
  assert.equal(activityFor("matchup_reply_viewed"), null);
  assert(!activitySchema.safeParse({ action: "reply", kind: "songs" }).success);
  assert(!activitySchema.safeParse({ action: "rank", userId: "someone" }).success);
  assert(!activitySchema.safeParse({ action: "unrecognized" }).success);
});

test("analytics disabled without a valid measurement ID, and only the isolated tag receives queued events", async t => {
  const before = process.env.NEXT_PUBLIC_GA_ID;
  t.after(() => {
    if (before === undefined) delete process.env.NEXT_PUBLIC_GA_ID;
    else process.env.NEXT_PUBLIC_GA_ID = before;
    for (const name of ["window", "location", "sessionStorage"]) Reflect.deleteProperty(globalThis, name);
  });
  const storage = new Map<string, string>();
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    requests.push(String(options.body));
    return new Response(null, { status: 204 });
  });
  const parent = { songRankerHits: [] as Array<[string, string, Record<string, unknown>]> };
  Object.assign(globalThis, { window: parent, location: { pathname: "/share/some-person" },
    sessionStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) } });
  process.env.NEXT_PUBLIC_GA_ID = '<script>no</script>';
  assert.equal(analyticsFrame().status, 404);
  track("ranking_choice", { kind: "songs" });
  assert.equal(parent.songRankerHits.length, 0);
  assert.equal(requests.length, 0);
  process.env.NEXT_PUBLIC_GA_ID = "G-TEST12345";
  track("page_view");
  trackPlacement("books", 50, "privateList", "import", 0);
  trackPlacement("books", 50, "privateList", "import", 0);
  trackPlacement("songs", 2, "privateList");
  track("ranking_choice", { kind: "songs" });
  track("ranking_choice", { kind: "songs" });
  assert.equal(requests.length, 2);
  trackUnreadReply("books", "friends", 293654);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(JSON.parse(requests[2]), { action: "reply", kind: "books", replyId: 293654 });
  const seen = parent.songRankerHits;
  assert.equal(seen.at(-1)?.[0], "matchup_reply_viewed");
  assert.doesNotMatch(JSON.stringify(seen), /293654|replyId/);
  assert.deepEqual(seen.filter(h => h[0] === "ranking_milestone").map(h => h[2].milestone), [1,5,10,25,50,1]);
  assert.equal(seen.filter(h => h[0] === "ranking_first_choice").length, 1);
  assert.doesNotMatch(JSON.stringify([seen, requests]), /some-person|privateList/);
  const html = await analyticsFrame().text();
  const script = html.match(/<script>([^]*?)<\/script>/)?.[1];
  assert(script);
  const win = { dataLayer: [] as Array<[string, string, Record<string, unknown>]> };
  runInNewContext(script, { parent, window: win, location: { origin: "https://songranker.com" },
    document: { createElement: () => ({}), head: { append() {} } } });
  track("friend_request_sent");
  const ga = win.dataLayer.filter(([op]) => op === "event");
  assert.equal(ga.length, seen.length + 1);
  assert.equal(ga[0][2].page_location, "https://songranker.com/share/songs");
  assert.equal(ga.at(-1)?.[1], "friend_request_sent");
  assert.equal(ga.filter(h => h[1] === "page_view").length, 1);
});

async function fixture() {
  const db = createClient({ url: "file::memory:" });
  await db.batch([
    "CREATE TABLE users(id TEXT PRIMARY KEY)",
    "CREATE TABLE matchups(token TEXT PRIMARY KEY, sender_id TEXT, created_at INTEGER)",
    "CREATE TABLE matchup_answers(id INTEGER PRIMARY KEY, token TEXT, responder_id TEXT, answered_at INTEGER)",
    "INSERT INTO users VALUES ('guest_a'), ('a'), ('b'), ('c'), ('d'), ('e'), ('f')",
  ]);
  return db;
}

test("a guest and their account share one active day, including concurrent events and retries", async t => {
  const db = await fixture();
  t.after(() => db.close());
  assert.deepEqual((await socialReport(db)).returns, []);
  const song = { action: "rank", kind: "songs" } as const;
  assert.equal(await recordActivity(db, "guest_a", song), 0);
  assert.equal(await recordActivity(db, "guest_a", song), null);
  await claimActivity(db, "guest_a", "a");
  await db.execute("DELETE FROM users WHERE id='guest_a'");
  assert.equal(await recordActivity(db, "a", song), null);
  assert.equal(await recordActivity(db, "guest_a", song), null);
  assert.equal(await recordActivity(db, "b", { action: "friend_list", kind: "movies" }), null);
  const first = await Promise.all([recordActivity(db, "b", song), recordActivity(db, "b", { action: "answer", kind: "shows" })]);
  assert.equal(first.filter(day => day === 0).length, 1);
  assert.equal((await socialReport(db)).categories.find(c => c.kind === "songs")?.rankers, 2);
  for (const days of [1, 2, 7, 30]) {
    await db.execute({ sql: "UPDATE activity_days SET day=day-? WHERE user_id='a'", args: [days] });
    assert.equal(await recordActivity(db, "a", song), days === 2 ? null : days);
    await db.execute("DELETE FROM activity_days WHERE user_id='a' AND day=unixepoch()/86400");
    await db.execute({ sql: "UPDATE activity_days SET day=day+? WHERE user_id='a'", args: [days] });
  }
});

test("the same unread answer cannot count as a return from Friends or another device", async t => {
  const db = await fixture();
  t.after(() => db.close());
  await db.batch([
    "ALTER TABLE matchups ADD COLUMN kind TEXT",
    "INSERT INTO matchups VALUES ('m', 'a', unixepoch(), 'songs')",
    "INSERT INTO matchup_answers VALUES (1, 'm', 'b', unixepoch()), (2, 'm', 'c', unixepoch())",
  ]);
  const view = { action: "reply", kind: "songs", replyId: 1 } as const;
  assert.equal(await recordActivity(db, "b", view), "revisited");
  assert.equal(await recordActivity(db, "a", { ...view, kind: "books" }), "revisited");
  assert.equal(await recordActivity(db, "a", view), 0);
  await db.execute("UPDATE activity_days SET day=day-1");
  assert.equal(await recordActivity(db, "a", view), "revisited");
  assert.equal((await db.execute("SELECT * FROM activity_days")).rows.length, 1);
  assert.equal(await recordActivity(db, "a", { ...view, replyId: 2 }), 1);
});

test("social return cohorts stay fixed and incomplete windows never depress the rates", async t => {
  const db = await fixture();
  t.after(() => db.close());
  await recordActivity(db, "e", { action: "rank", kind: "books" });
  const day = Math.floor(Date.now()/86400000);
  for (const [id, age, action] of [
    ["a", 31, "rank"], ["a", 24, "rank"], ["a", 1, "reply"],
    ["b", 12, "rank"], ["b", 11, "answer"], ["b", 11, "friend_list"],
    ["c", 10, "rank"], ["c", 10, "friend_list"], ["c", 3, "friend_list"],
    ["d", 7, "rank"], ["d", 6, "reply"],
    ["f", 14, "guest_rank"], ["f", 13, "rank"],
  ] as const) {
    await db.execute({sql:"INSERT INTO activity_days VALUES (?,?,?,'books')", args:[id,day-age,action]});
  }
  const first = (day - 31) * 86400 + 60;
  async function answer(token: string, sender: string, recipient: string, created: number, answered: number) {
    await db.execute({sql:"INSERT INTO matchups VALUES (?,?,?)", args:[token,sender,created]});
    await db.execute({sql:"INSERT INTO matchup_answers(token,responder_id,answered_at) VALUES (?,?,?)", args:[token,recipient,answered]});
  }
  await answer("first","a","c",first-1,first);
  await answer("old","a","c",first+60,first+90000);
  await answer("back","c","a",first+86400,first+90000);
  await answer("batch","b","f",first,first+100);
  await answer("late","f","b",first+86400,first+90000);
  await answer("pending","e","c",day*86400-1,day*86400);
  const report = await socialReport(db);
  const week = report.returns.filter(row => row.window === "Days 1-7");
  assert.deepEqual(week.map(r => [r.cohort, r.eligible, r.returned]), [
    ["Guest only",1,1], ["Other social activity",1,0], ["Received a reply",1,1], ["Signed in without interaction",1,1],
  ]);
  assert.equal(report.returns.find(r => r.window === "Day 30")?.returned, 1);
  assert.equal(report.returns.find(r => r.window === "Day 1" && r.cohort === "Signed in without interaction")?.eligible, 2);
  assert.equal(report.pairs[1].pairs_with_an_answer, 2);
  assert.equal(report.pairs[1].repeat_pairs, 1);
  assert.equal(report.pairs[1].recipient_started_a_repeat, 1);
  assert.equal(report.pairs[2].pairs_with_an_answer, 1);
  assert.equal(report.pairs[2].repeat_pct, null);
});
