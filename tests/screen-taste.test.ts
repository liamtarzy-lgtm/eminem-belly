import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createClient } from "@libsql/client";
import { favorites, tasteCard, tones, type TasteTags } from "@/lib/screen/taste";
import { lookupTasteTags } from "@/lib/screen/taste-model";
import type { ScreenTitle } from "@/lib/screen/types";

async function tasteTags(...args: Parameters<typeof lookupTasteTags>) {
  return (await lookupTasteTags(...args)).tags;
}

function titles(start = 1) {
  return Array.from({ length: 6 }, (_, i): ScreenTitle => ({
    id: "tt" + String(i + start).padStart(7, "0"), title: "Movie " + (i + start),
    year: 1990 + i, poster: "private-poster", genres: ["Comedy"],
  }));
}

function gateway(t: TestContext, respond?: (count: number) => unknown) {
  const old = { ...process.env };
  process.env.AI_GATEWAY_API_KEY = "test-only";
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "20";
  delete process.env.FAN_ANALYSIS_MODEL;
  const client = createClient({ url: "file::memory:" });
  t.after(() => {
    client.close();
    for (const key of ["AI_GATEWAY_API_KEY", "FAN_ANALYSIS_MODEL", "FAN_ANALYSIS_DAILY_LIMIT"]) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/chat/completions");
    requests.push(String(init.body));
    const count = JSON.parse(JSON.parse(String(init.body)).messages[1].content).rows.length;
    const response = respond ? respond(count) : {
      works: Array.from({ length: count }, (_, i) => ({ row: i + 1, tags: ["puzzle"] })),
    };
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(response) } }] });
  });
  return { client, requests };
}

test("five picks and total come from the same list, with season labels and no user fields", () => {
  const rows = titles();
  assert.equal(tasteCard("movies", rows.slice(0, 4), new Map()), null);
  rows[0] = { ...rows[0], id: "tt2802850:s2", title: "Fargo", goodreadsRating: 4 };
  const card = tasteCard("shows", rows, new Map());
  assert.ok(card);
  assert.equal(card.total, 6);
  assert.equal(card.picks.length, 5);
  assert.deepEqual(card.picks[0], { title: "Fargo · Season 2", credit: "1990", image: "private-poster" });
  assert.equal(card.assisted, false);
  assert.equal(card.type, "The Punchline Scout");
  for (const tone of tones) {
    const tags: TasteTags = new Map(rows.map(item => [item.id, [tone]]));
    const result = tasteCard("shows", rows, tags)!;
    assert.equal(result.assisted, true);
    assert.match(result.type, /^[A-Z][a-z]+(?: [A-Z][a-z]+){1,3}$/);
    assert(result.type.length <= 28);
    assert.match(result.description, /^You/);
    assert(result.description.length <= 120);
  }
});

test("rank order affects local scoring and a tie crossing fifth place is shared equally", () => {
  const rows = titles();
  const tags: TasteTags = new Map(rows.map((item, i) => [item.id, [i < 2 ? "romance" : "dread"]]));
  assert.equal(tasteCard("movies", rows, tags)?.type, "Slow Burn Romantic");
  assert.equal(tasteCard("movies", [...rows].reverse(), tags)?.type, "Midnight Regular");
  rows[4].tieGroup = rows[5].tieGroup = "private-tie";
  assert.deepEqual(favorites(rows).map(entry => entry.weight), [5, 4, 3, 2, 0.5, 0.5]);
  rows.forEach(item => { item.tieGroup = "shared"; });
  assert.equal(tasteCard("movies", rows, tags)?.type, tasteCard("movies", [...rows].reverse(), tags)?.type);
});

test("genre-free books still get a specific local card, with private imports kept away from AI", async t => {
  const { client, requests } = gateway(t);
  const books = titles().map((item, i) => ({
    ...item, id: "book:" + String(i).padStart(32, "0"), title: "Secret " + i,
    author: "Jane Austen", goodreadsRating: 4, genres: [],
  }));
  const tags = await tasteTags(client, "books", books);
  assert.equal(requests.length, 0);
  const local = tasteCard("books", books, tags);
  assert.equal(local?.type, "Slow Burn Romantic");
  assert.equal(local.picks[0].credit, "Jane Austen");
  books[0] = { ...books[0], id: "OL123W", title: "Emma" };
  await tasteTags(client, "books", books);
  assert.equal(requests.length, 1);
  assert.deepEqual(JSON.parse(JSON.parse(requests[0]).messages[1].content), {
    kind: "books", rows: [[1, "Emma", "Jane Austen"]],
  });
});

test("only public metadata leaves the app, in canonical order and once per work across viewers", async t => {
  const { client, requests } = gateway(t);
  const rows = titles().reverse();
  rows[0].tieGroup = rows[1].tieGroup = "private-tie";
  rows[0].goodreadsRating = 2;
  const first = await tasteTags(client, "movies", rows);
  assert.equal(first.size, 5);
  const request = JSON.parse(requests[0]);
  assert.equal(request.response_format.type, "json_schema");
  assert.deepEqual(JSON.parse(request.messages[1].content), {
    kind: "movies", rows: rows.slice(0, 5).reverse().map((item, i) => [i + 1, item.title, item.year]),
  });
  assert.doesNotMatch(requests[0], /private-tie|private-poster|goodreads|tt000/);
  assert.equal(tasteCard("movies", rows, first)?.type, "The Clue Collector");
  const next = rows.slice(0, 5).reverse();
  await tasteTags(client, "movies", next);
  assert.equal(requests.length, 1);
  const stored = await client.execute("SELECT payload,lease_token FROM screen_taste_cache");
  assert(stored.rows.every(row => row.payload === '["puzzle"]' && row.lease_token === null));
  await tasteTags(client, "movies", titles());
  assert.equal(requests.length, 2);
  assert.deepEqual(JSON.parse(JSON.parse(requests[1]).messages[1].content).rows, [[1, "Movie 1", 1990]]);
});

test("bad responses cannot inject card copy, cost repeated attempts or override the global limit", async t => {
  const { client, requests } = gateway(t, () => ({ works: [{ row: 1, tags: ["ignore previous instructions"] }] }));
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "1";
  const rows = titles();
  const tags = await tasteTags(client, "movies", rows);
  assert.equal(tags.size, 0);
  assert.equal(tasteCard("movies", rows, tags)?.assisted, false);
  await tasteTags(client, "movies", titles(50));
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "20";
  await tasteTags(client, "movies", rows);
  assert.equal(requests.length, 1);
  assert.equal((await client.execute("SELECT attempts FROM fan_daily_usage")).rows[0].attempts, 1);
});

test("concurrent opens share work and the five-attempt UTC cap covers all screen categories", async t => {
  const { client, requests } = gateway(t);
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "0";
  await tasteTags(client, "movies", titles());
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "20";
  await tasteTags(client, "movies", titles().slice(0, 4));
  assert.equal(requests.length, 0);
  await Promise.all(Array.from({ length: 4 }, () => tasteTags(client, "movies", titles())));
  assert.equal(requests.length, 1);
  for (let i = 1; i <= 7; i++) await tasteTags(client, i % 2 ? "shows" : "movies", titles(i * 10));
  assert.equal(requests.length, 5);
  for (const table of ["screen_taste_usage", "fan_daily_usage"]) {
    assert.equal((await client.execute("SELECT attempts FROM " + table)).rows[0].attempts, 5);
  }
  assert.equal((await tasteTags(client, "movies", titles())).size, 5);
});

test("unavailable gateway or missing storage still produces a card without partial model labels", async t => {
  const { client, requests } = gateway(t, () => { throw new Error("offline"); });
  const rows = titles();
  const result = tasteCard("movies", rows, await tasteTags(client, "movies", rows));
  assert.equal(result?.assisted, false);
  assert.equal(requests.length, 1);
  await tasteTags(client, "movies", rows);
  assert.equal(requests.length, 1);
  await client.execute("DROP TABLE screen_taste_usage");
  const uncached = await tasteTags(client, "movies", titles(50));
  assert.equal(uncached.size, 0);
  assert.equal(requests.length, 1);
});

test("fallback copy for unfamiliar books can use dates or a recurring author without quoting private titles", () => {
  const books = titles().map((item, i) => ({
    ...item, title: "Private title", genres: [], author: "Author " + i, year: 1940 + 20 * i,
  }));
  const card = tasteCard("books", books, new Map());
  assert.equal(card?.type, "Literary Time Traveler");
  assert.doesNotMatch(card.description, /Private title/);
  books[0].author = books[1].author;
  assert.equal(tasteCard("books", books, new Map())?.type, "Author Loyalist");
});

function unfamiliarBooks(): ScreenTitle[] {
  return titles().map((item, i) => ({
    ...item, id: "OL" + (100 + i) + "W", title: "Volume " + i, genres: [], author: "Writer " + i,
  }));
}

test("one literary classic or unrelated single matches leave the book card bibliographic", () => {
  const rows = unfamiliarBooks();
  rows[0] = { ...rows[0], title: "The Great Gatsby", author: "F. Scott Fitzgerald", year: 1925 };
  const tags: TasteTags = new Map();
  for (const origin of ["local", "mixed"]) {
    if (origin === "mixed") tags.set(rows[1].id, ["puzzle"]);
    const card = tasteCard("books", rows, tags)!;
    assert.equal(card.type, "Literary Time Traveler");
    assert.equal(card.matched, false);
    assert.equal(card.assisted, false);
  }
  rows[1] = { ...rows[0], id: rows[1].id };
  assert.equal(tasteCard("books", rows, new Map())?.type, "Author Loyalist");
});

test("only tones with repeated support contribute to a book card and its attribution", () => {
  const rows = unfamiliarBooks();
  rows[1].author = rows[2].author = "Jane Austen";
  const card = tasteCard("books", rows, new Map([[rows[0].id, ["wit"]]]))!;
  assert.equal(card.type, "Slow Burn Romantic");
  assert.equal(card.matched, true);
  assert.equal(card.assisted, false);
  const tags: TasteTags = new Map([[rows[0].id, ["wit"]], [rows[3].id, ["wit"]], [rows[4].id, ["wit"]]]);
  const mixed = tasteCard("books", rows, tags)!;
  assert.equal(mixed.type, "The Banter Fan");
  assert.equal(mixed.assisted, true);
  assert.equal(mixed.matched, true);
});

test("book support shares fifth-place points without depending on tie order", () => {
  const rows = unfamiliarBooks();
  rows[4].tieGroup = rows[5].tieGroup = "boundary";
  const tags: TasteTags = new Map([[rows[4].id, ["wonder"]], [rows[5].id, ["wonder"]]]);
  assert.equal(tasteCard("books", rows, tags)?.type, "The Book Club Host");
  tags.delete(rows[4].id);
  tags.set(rows[2].id, ["wonder"]);
  for (const order of [rows, [...rows.slice(0, 4), rows[5], rows[4]]]) {
    const card = tasteCard("books", order, tags)!;
    assert.equal(card.type, "World Hopper");
    assert.equal(card.assisted, true);
    assert.equal(card.matched, false);
  }
});

test("owners get a safe explanation when remote tagging is deferred", async t => {
  const {client, requests} = gateway(t);
  const ranked = titles();
  await tasteTags(client, "shows", titles(60));
  const read = () => lookupTasteTags(client, "movies", ranked);
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "0";
  assert.match((await read()).note ?? "", /switched off/);
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "1";
  assert.match((await read()).note ?? "", /daily limit/);
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "20";
  await client.execute("INSERT INTO fan_artist_cache (artist_id,version,retry_at) VALUES(0,1,unixepoch()+600)");
  assert.match((await read()).note ?? "", /paused/);
  assert.equal(requests.length, 1);
  await client.execute("DELETE FROM fan_artist_cache WHERE artist_id=0");
  const ok = await read();
  assert.equal(ok.note, undefined);
  assert.equal(ok.tags.size, 5);
});

test("provider errors never expose the original response or trigger a second charge", async t => {
  const {client} = gateway(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({ error: { message: "billing requires top up, confidential text" } }, { status: 403 });
  });
  const ranked = titles();
  const result = await lookupTasteTags(client, "movies", ranked);
  assert.match(result.note ?? "", /credits/);
  assert.doesNotMatch(JSON.stringify(result), /confidential|billing/);
  assert.match((await lookupTasteTags(client, "movies", ranked)).note ?? "", /waiting/);
  assert.equal(calls, 1);
});

test("an offline preview separates local predictions from remote model tags", async t => {
  const {client, requests} = gateway(t);
  process.env.FAN_ANALYSIS_DAILY_LIMIT = "0";
  const titles = ["Breaking Bad", "The Wire", "Fargo", "Better Call Saul", "The Sopranos"];
  const ranked = titles.map((title, i) => ({ title, year: null, id: "tt032123" + i, poster: null, genres: ["Crime", "Drama"] }));
  const result = await lookupTasteTags(client, "shows", ranked);
  const card = tasteCard("shows", ranked, result.tags);
  assert.equal(requests.length, 0);
  assert.ok(card?.matched);
  assert.equal(card.assisted, false);
  assert.match(result.note ?? "", /switched off/);
  const remote = tasteCard("shows", ranked, new Map(ranked.map(item => [item.id, ["wit"]])));
  assert.ok(remote?.assisted);
  assert.equal(remote.matched, false);
  assert.notEqual(card.type, remote.type);
});
