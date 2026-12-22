import { test } from "node:test";
import assert from "node:assert/strict";
import { searchArtistTracks } from "@/lib/deezer";

const guest = { id: 42, name: "Guest Artist" };
const lead = { id: 21, name: "Main Artist" };
const track = { id: 100, artist: lead, title: "Plain Title" };

test("a plain title qualifies through a co-lead ID on the full track, never a name coincidence", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    if (path === "/search") return Response.json({ data: [
      { ...track, id: 101, artist: guest, title: "Unrelated Song" },
      track, { ...track, id: 102 }, // same song on a second release
      { ...track, id: 103, artist: { id: 11, name: "Other" } },
      { ...track, id: 104, title: "Plain Title (Karaoke)" },
    ] });
    if (path === "/track/100") return Response.json({ ...track, contributors: [lead, guest] });
    if (path === "/track/103") return Response.json({
      ...track, id: 103, artist: { id: 11, name: "Other" }, contributors: [{ ...guest, id: 43 }],
    });
    throw new Error("unexpected request");
  });
  const matches = await searchArtistTracks(guest.id, guest.name, "plain title", false);
  assert.deepEqual(matches.map(s => [s.deezerId, s.featuredArtists]), [[100, ["Guest Artist"]]]);
  assert.equal(fetch.mock.callCount(), 3);
});

test("an explicit credit or a contributor ID needs no follow-up request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: [
    { ...track, title: "Plain Title (feat. Guest Artist)" },
    { ...track, id: 101, artist: { id: 11, name: "Other" }, contributors: [guest] },
    { ...track, id: 102, artist: { id: 12, name: "Someone" } },
  ] }));
  const matches = await searchArtistTracks(guest.id, guest.name, "plain title", false);
  assert.deepEqual(matches.map(s => s.deezerId), [100, 101]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("deep credit checks are bounded and failed lookups add no unverified tracks", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) =>
    new URL(url).pathname === "/search"
      ? Response.json({ data: Array.from({ length: 25 }, (_, i) => ({
          ...track, id: 500 + i, artist: { id: 600 + i, name: "Other " + i },
        })) })
      : new Response(null, { status: 503 }));
  assert.deepEqual(await searchArtistTracks(guest.id, guest.name, "Plain Title", false), []);
  assert.equal(fetch.mock.callCount(), 5);
});
