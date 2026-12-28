import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import sharp from "sharp";
import { matchupArtwork } from "@/lib/matchups/artwork";

const cover = "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg";

function solid(width = 32, height = 32, background = "#eb4241") {
  return sharp({ create: { width, height, channels: 3, background } });
}

test("the shared matchup PNG renders both song covers on their respective sides", async (t) => {
  process.env.DATABASE_URL = "file::memory:";
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  t.after(() => db.$client.close());
  const { createMatchupLink } = await import("@/lib/matchups/data");
  // tsx doesn't apply Next's server-build alias for next/navigation.
  const modules = createRequire(import.meta.url);
  const navigation = modules.resolve("next/navigation");
  const original = modules.cache[navigation];
  const server = modules.resolve("next/dist/api/navigation.react-server");
  await import("next/dist/api/navigation.react-server");
  modules.cache[navigation] = modules.cache[server];
  t.after(() => { modules.cache[navigation] = original; });
  const { default: render } = await import("@/app/matchup/[token]/opengraph-image");
  await db.$client.batch(await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  ));
  const other = cover.replace("/abc/", "/def/");
  await db.insert(schema.users).values({ id: "sender", email: "sender@example.org" });
  await db.insert(schema.songs).values([
    { id: 1, title: "First", primaryArtist: "Artist", eminemRole: "primary", artUrl: cover },
    { id: 2, title: "Second", primaryArtist: "Artist", eminemRole: "primary", artUrl: other },
  ]);
  const token = await createMatchupLink("sender", "songs", "1", "2");
  assert.ok(token);
  const images = new Map([
    [cover, await solid(320, 320, "#00ff00").png().toBuffer()],
    [other, await solid(320, 320, "#0000ff").png().toBuffer()],
  ]);
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    const image = images.get(url.href);
    return image ? new Response(new Uint8Array(image)) : new Response(null, { status: 404 });
  });
  const response = await render({ params: Promise.resolve({ token }) });
  const png = sharp(await response.arrayBuffer());
  assert.equal((await png.metadata()).format, "png");
  // Count pixels in each half so spacing and typography can change independently.
  const { data, info } = await png.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let leftGreen = 0, rightBlue = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const left = (i / info.channels) % info.width < info.width / 2;
    if (left && data[i + 1] > 230 && data[i + 2] < 25) leftGreen++;
    if (!left && data[i + 2] > 230 && data[i + 1] < 25) rightBlue++;
  }
  assert.ok(leftGreen > 40_000, "missing green cover on the left");
  assert.ok(rightBlue > 40_000, "missing blue cover on the right");
});

test("embeds Deezer and Apple covers and catalog posters as bounded JPEG data URLs", async (t) => {
  const images = [
    [cover, await solid(1000, 1000).jpeg().toBuffer()],
    ["https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg", await solid().png().toBuffer()],
    ["https://images.metahub.space/poster/small/tt1234567/img", await solid(600, 900).webp().toBuffer()],
    ["https://static.tvmaze.com/uploads/images/medium_portrait/5/123.jpg", await solid().jpeg().toBuffer()],
    ["https://covers.openlibrary.org/b/id/123-M.jpg?default=false", await solid().jpeg().toBuffer()],
  ] as const;
  const files = new Map<string, Buffer>(images);
  t.mock.method(globalThis, "fetch", async (url: URL) => new Response(new Uint8Array(files.get(url.href)!)));
  for (const [url] of images) {
    const result = await matchupArtwork(url);
    assert.ok(result, url);
    assert.match(result, /^data:image\/jpeg;base64,/);
    const output = Buffer.from(result.split(",")[1], "base64");
    const info = await sharp(output).metadata();
    assert.equal(info.format, "jpeg");
    assert.ok(info.width <= 480 && info.height <= 480);
    if (url.includes("metahub")) assert.deepEqual([info.width, info.height], [320, 480]);
  }
});

test("checks every Cover Art Archive redirect with one shared deadline and no credentials", async (t) => {
  const urls = [
    "https://coverartarchive.org/release/123/front-500",
    "https://archive.org/download/mbid-123/mbid-123-500.jpg",
    "https://ia801234.us.archive.org/3/items/mbid-123/mbid-123-500.jpg",
  ];
  const image = new Uint8Array(await solid().jpeg().toBuffer());
  const requests: string[] = [];
  const signals = new Set<AbortSignal>();
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    requests.push(url.href);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal);
    signals.add(options.signal);
    return requests.length < urls.length ? Response.redirect(urls[requests.length]) : new Response(image);
  });
  assert.ok(await matchupArtwork(urls[0]));
  assert.deepEqual(requests, urls);
  assert.equal(signals.size, 1);
});

test("rejects unsafe URLs both directly and as redirect targets", async (t) => {
  const requests: string[] = [];
  let destination = "";
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    requests.push(url.href);
    return Response.redirect(destination);
  });
  for (destination of [
    "https://127.0.0.1/admin", "https://cdn-images.dzcdn.net.evil.example/images/cover/a.jpg",
    "http://cdn-images.dzcdn.net/images/cover/a.jpg", "https://user:pwd@is1-ssl.mzstatic.com/a.jpg",
    "https://is1-ssl.mzstatic.com:444/a.jpg", "https://api.deezer.com/user/123",
    "https://evil.archive.org/3/items/mbid-fake/file.jpg",
  ]) {
    assert.equal(await matchupArtwork(destination), null);
    assert.equal(await matchupArtwork(cover), null);
    assert.deepEqual(requests.splice(0), [cover]);
  }
  assert.equal(await matchupArtwork(null), null);
  assert.equal(await matchupArtwork("invalid"), null);
  assert.deepEqual(requests, []);
  destination = cover;
  assert.equal(await matchupArtwork(cover), null);
  assert.equal(requests.length, 4);
});

test("rejects excess bytes, excess pixels, broken images and unavailable covers", async (t) => {
  const small = new Uint8Array(await solid().jpeg().toBuffer());
  const huge = new Uint8Array(await solid(4096, 4096).png().toBuffer());
  let cancelled = false;
  const responses = [
    new Response(small, { headers: { "content-length": "3000000" } }),
    new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(small);
        controller.enqueue(new Uint8Array(2 * 1024 * 1024));
      },
      cancel() { cancelled = true; },
    })),
    new Response(huge),
    new Response(small.subarray(0, 10)),
    new Response('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>', {
      headers: { "content-type": "image/png" },
    }),
    new Response(small, { status: 404 }),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const next = responses.shift();
    if (!next) throw new DOMException("Timeout", "TimeoutError");
    return next;
  });
  for (let i = responses.length; i > 0; i--) assert.equal(await matchupArtwork(cover), null);
  assert.equal(responses.length, 0);
  assert.ok(cancelled);
  assert.equal(await matchupArtwork(cover), null);
});
