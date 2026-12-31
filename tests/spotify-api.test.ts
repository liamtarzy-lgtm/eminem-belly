import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  createPlaylist, listPlaylists, matchTracks, playlistTracks, SpotifyError,
} from "@/lib/spotify/api";

const token = "test-token";
const id = (i: number) => String(i).padStart(22, "A");
const playlist = { id: id(7), public: false };
const url = `https://open.spotify.com/playlist/${playlist.id}`;
const track = {
  id: id(1), type: "track", name: "One", artists: [{ name: "Artist" }],
  duration_ms: 120_000, explicit: true,
};
const song = { title: "One", artist: "Artist" };
const metadata = { id: id(1), ...song, explicit: true };

function mock(t: TestContext, ...responses: (Response | Error)[]) {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    requests.push(new Request(input, init));
    const response = responses.shift();
    if (!response || response instanceof Error) throw response ?? new Error("Unexpected request");
    return response;
  });
  return requests;
}

test("playlist pages only return names, IDs and numeric offsets, with uncached authenticated requests", async t => {
  const requests = mock(t, Response.json({
    items: [
      null, { id: "invalid", name: "Skip" }, { id: id(1), name: " " },
      { id: id(2), name: "  Favorites ", description: "Private" },
    ],
    next: "https://example.org/?offset=100",
  }), Response.json({ items: [], next: null }));
  assert.deepEqual(await listPlaylists(token, 0), { items: [{ id: id(2), name: "Favorites" }], next: 4 });
  assert.deepEqual(await listPlaylists(token, 4), { items: [], next: null });
  assert.equal(requests.length, 2);
  for (const [index, req] of requests.entries()) {
    assert.equal(req.url, `https://api.spotify.com/v1/me/playlists?offset=${index * 4}&limit=50`);
    assert.equal(req.method, "GET");
    assert.equal(req.headers.get("Authorization"), `Bearer ${token}`);
    assert.equal(req.cache, "no-store");
    assert.equal(req.redirect, "error");
  }
});

test("playlist items skip unavailable, non-song, local and restricted entries without dropping credits", async t => {
  const items = [
    { item: { ...track, artists: [...track.artists, { name: "Guest" }], preview_url: "unused" } },
    { item: null }, null, { item: { ...track, id: null } },
    { item: { ...track, type: "episode" } }, { item: { ...track, is_local: true } },
    { item: track, is_local: true }, { item: { ...track, is_playable: false } },
    { item: { ...track, restrictions: { reason: "market" } } }, { item: { ...track, artists: [] } },
    { item: { ...track, explicit: false } },
  ];
  const requests = mock(t, Response.json({ items, next: "https://example.org" }));
  assert.deepEqual(await playlistTracks(token, playlist.id, 100), {
    items: [{ ...metadata, artist: "Artist, Guest" }, { ...metadata, explicit: false }],
    skipped: 9, next: 111,
  });
  assert.equal(requests[0].url, `https://api.spotify.com/v1/playlists/${playlist.id}/items?offset=100&limit=100`);
});

test("search checks credits, version, duration and album while preserving order and reusing queries", async t => {
  const candidates = [
    { ...track, id: id(2), name: "One (Live)" },
    { ...track, id: id(3), artists: [{ name: "Other" }] },
    { ...track, id: id(4), duration_ms: 130_000 },
    { ...track, id: id(5), is_playable: false },
    { ...track, album: { name: "First" } },
    { ...track, id: id(6), album: { name: "Second" } },
  ];
  const result = () => Response.json({ tracks: { items: candidates } });
  const requests = mock(t, result(), result(), result());
  assert.deepEqual(await matchTracks(token, [
    { ...song, durationMs: 120_000, album: "Second" }, { ...song, title: "A + B & C" },
    { ...song, title: "" }, { ...song, durationMs: 120_000, album: "First" },
    { ...song, durationMs: 140_000 }, { ...song, title: "One (Remix)" },
  ]), [{ ...metadata, id: id(6) }, null, null, metadata, null, null]);
  assert.equal(requests.length, 3);
  for (const req of requests) {
    const target = new URL(req.url);
    assert.equal(target.origin + target.pathname, "https://api.spotify.com/v1/search");
    assert.equal(req.method, "GET");
    assert.equal(target.searchParams.get("type"), "track");
    assert.equal(target.searchParams.get("limit"), "10");
  }
  assert.equal(new URL(requests[1].url).searchParams.get("q"), "A + B & C Artist");
});

test("search stops after a rate-limited batch without scheduling more requests", async t => {
  const empty = () => Response.json({ tracks: { items: [] } });
  const requests = mock(t, empty(), new Response(null, { status: 429 }), empty());
  const songs = Array.from({ length: 10 }, (_, i) => ({ ...song, title: String(i) }));
  await assert.rejects(matchTracks(token, songs), { status: 429 });
  assert.equal(requests.length, 3);
});

test("invalid input never sends a request or creates an empty playlist", async t => {
  const requests = mock(t);
  for (const offset of [NaN, -1, 1.5, 100_001]) {
    await assert.rejects(listPlaylists(token, offset), { status: 400 });
  }
  await assert.rejects(listPlaylists("", 0), { status: 401 });
  await assert.rejects(playlistTracks(token, "../me", 0), { status: 400 });
  await assert.rejects(matchTracks(token, Array(11).fill(song)), { status: 400 });
  await assert.rejects(createPlaylist(token, " ", [track.id]), { status: 400 });
  await assert.rejects(createPlaylist(token, "x".repeat(101), [track.id]), { status: 400 });
  await assert.rejects(createPlaylist(token, "Name", []), { status: 400 });
  await assert.rejects(createPlaylist(token, "Name", [track.id, "invalid"]), { status: 400 });
  assert.equal(requests.length, 0);
});

test("Spotify errors keep useful status codes and never return upstream messages or retry", async t => {
  const statuses = [401, 403, 404, 429, 503];
  const requests = mock(t, ...statuses.map(status => new Response("private", { status })),
    new Error("private"), new Response("private"), Response.json({ tracks: {} }));
  for (const status of [...statuses, 502, 502]) {
    await assert.rejects(listPlaylists(token, 0), error =>
      error instanceof SpotifyError && error.status === status && !error.message.includes("private"));
  }
  await assert.rejects(matchTracks(token, [song]), { status: 502 });
  assert.equal(requests.length, 8);
});

test("one private playlist is created and receives ordered groups of 100 without overlapping submissions", async t => {
  const ids = Array.from({ length: 201 }, (_, i) => id(i));
  const requests = mock(t, Response.json({ ...playlist, external_urls: { spotify: "https://example.org" } }, { status: 201 }),
    ...[1, 2, 3].map(i => Response.json({ snapshot_id: String(i) }, { status: 201 })));
  const first = createPlaylist(token, " My list ", ids);
  await assert.rejects(createPlaylist(token, "My list", ids), { status: 409 });
  assert.deepEqual(await first, { url, added: 201, complete: true });
  assert.equal(requests.length, 4);
  assert.equal(requests[0].url, "https://api.spotify.com/v1/me/playlists");
  assert.deepEqual(await requests[0].json(), { name: "My list", public: false });
  for (const req of requests) {
    assert.equal(req.method, "POST");
    assert.equal(req.headers.get("Content-Type"), "application/json");
  }
  for (const [i, req] of requests.slice(1).entries()) {
    assert.equal(req.url, `https://api.spotify.com/v1/playlists/${playlist.id}/items`);
    assert.deepEqual(await req.json(), { uris: ids.slice(i * 100, i * 100 + 100).map(id => `spotify:track:${id}`) });
  }
});

test("creation requires a confirmed private ID and never appends songs after an uncertain response", async t => {
  const requests = mock(t,
    new Error("Network loss"), Response.json({ id: playlist.id }), Response.json({ ...playlist, id: "../" }),
    Response.json({ ...playlist, public: true }), new Response(null, { status: 403 }));
  const create = () => createPlaylist(token, "My list", [track.id]);
  for (let i = 0; i < 3; i++) await assert.rejects(create(), /Check Spotify/);
  await assert.rejects(create(), /public playlist/);
  await assert.rejects(create(), { status: 403 });
  assert.equal(requests.length, 5);
  assert.ok(requests.every(req => req.url === "https://api.spotify.com/v1/me/playlists"));
});

test("an interrupted export returns the link and confirmed count, even if the first append failed", async t => {
  const requests = mock(t,
    Response.json(playlist), Response.json({ snapshot_id: "one" }), new Response(null, { status: 429 }),
    Response.json(playlist), Response.json({}), Response.json(playlist), new Error("Offline"));
  const create = () => createPlaylist(token, "Test", Array(210).fill(track.id));
  assert.deepEqual(await create(), { url, added: 100, complete: false });
  assert.deepEqual(await create(), { url, added: 0, complete: false });
  assert.deepEqual(await create(), { url, added: 0, complete: false });
  assert.equal(requests.length, 7);
});
