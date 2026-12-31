import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareAppleMusic } from "@/lib/apple/client";
import { getLibraryPlaylists, getPlaylistTracks, getTopArtists } from "@/lib/apple/library";

const playlists = "/v1/me/library/playlists";
const tracks = playlists + "/p.my-list/tracks";
const artwork = { url: "https://is1-ssl.mzstatic.com/thumb/{w}x{h}.{f}" };
const thumbnail = "https://is1-ssl.mzstatic.com/thumb/160x160.jpg";

test("Apple Music library browsing", async t => {
  const requests: { path: string; params: Record<string, string> }[] = [];
  const responses: unknown[] = [];
  let owner = "listener";
  const music = {
    isAuthorized: true,
    api: { async music(path: string, params: Record<string, string>) {
      if (path === "/v1/me/storefront") return { data: { data: [{ id: "us" }] } };
      requests.push({ path, params });
      assert.ok(responses.length, "unexpected Apple Music request");
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return { data: response };
    } },
  };
  Object.assign(globalThis, { window: {
    localStorage: { getItem: () => owner },
    MusicKit: { configure: async () => music },
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  t.mock.method(globalThis, "fetch", async () => Response.json({ token: "test-token", accountId: owner }));
  assert.equal(await prepareAppleMusic(owner), true);
  assert.equal(requests.length, 0);

  await t.test("reads ordered, distinct artist catalog IDs from Replay, following only the artist view", async () => {
    const artist = { type: "artists", id: "33", attributes: { name: "Artist One", artwork } };
    const row = { id: "123", relationships: { artist: { data: [artist] } } };
    const next = "/v1/me/music-summaries/2025/view/top-artists?offset=1";
    const view = { data: [row], next };
    responses.push(
      { data: [{ attributes: { year: 2025 }, views: { "top-artists": view } }] },
      { data: [row, {}, { ...artist, id: "2", attributes: { name: "Two", artwork: { url: "https://example.org" } } }],
        next: "/v1/me/music-summaries/../private/top-artists?offset=3" },
    );
    const result = await getTopArtists();
    assert.deepEqual(requests, [
      { path: "/v1/me/music-summaries", params: {
        "filter[year]": "latest", views: "top-artists", "include[artist-period-summaries]": "artist",
      } },
      { path: next, params: {} },
    ]);
    assert.deepEqual(result, { year: "2025", source: "top-artists", artists: [
      { id: "33", name: "Artist One", artwork: thumbnail },
      { id: "2", name: "Two", artwork: undefined },
    ] });
  });

  await t.test("labels a song-derived fallback and counts distinct songs, breaking ties by Replay order", async () => {
    const song = (id: string, artistName: string) => ({ id, type: "songs", attributes: { name: id, artistName } });
    const data = [song("11", "B"), song("11", "B"), song("12", "A"), song("13", " a "), song("14", "C")];
    responses.push(
      { data: [{ views: {} }] },
      { data: [{ attributes: { year: 2024 }, views: { "top-songs": { data } } }] },
    );
    assert.deepEqual(await getTopArtists(), { year: "2024", source: "top-songs", artists: [
      { id: null, name: "A" }, { id: null, name: "B" }, { id: null, name: "C" },
    ] });
  });

  await t.test("treats unavailable Replay as empty without disconnecting or masking rate limits", async () => {
    const denied = Object.assign(new Error("private"), { status: 403 });
    responses.push(denied, denied);
    assert.deepEqual((await getTopArtists()).artists, []);
    responses.push({ data: [] }, { data: [] });
    assert.deepEqual((await getTopArtists()).artists, []);
    responses.push(Object.assign(new Error("private"), { status: 429 }));
    await assert.rejects(getTopArtists(), /busy/);
    assert.equal(responses.length, 0);
  });

  await t.test("loads playlist pages on demand, discarding invalid IDs and unrelated cursor parameters", async () => {
    const count = requests.length;
    const entry = { id: "p.my-list", type: "library-playlists", attributes: { name: "Roadtrip", artwork } };
    responses.push({ data: [entry, { ...entry, id: "../x" }, null],
      next: playlists + "?offset=100&limit=1&unexpected=true" });
    const page = await getLibraryPlaylists();
    assert.deepEqual(page.playlists, [{ id: "p.my-list", name: "Roadtrip", artwork: thumbnail }]);
    assert.equal(requests.length, count + 1);
    assert.ok(page.next);
    responses.push({ data: [], next: page.next });
    assert.equal((await getLibraryPlaylists(page.next)).next, undefined);
    assert.deepEqual(requests.slice(count), [
      { path: playlists, params: { limit: "100" } },
      { path: playlists, params: { limit: "100", offset: "100" } },
    ]);
  });

  await t.test("preserves playlist order and duplicates, and supports library-only songs for local ranking", async () => {
    const first = { id: "a.123", type: "library-songs", attributes: {
      name: "Sun", artistName: "Day", playParams: { catalogId: "123" }, artwork,
    } };
    const catalog = { id: "456", type: "songs", attributes: {
      name: "Rain", artistName: "Night", durationInMillis: 180000, albumName: "Clouds", isrc: "USAAA0100001",
    } };
    const linked = { type: "library-songs", id: "i.fn", relationships: { catalog: { data: [catalog] } } };
    const local = { id: "i.mine", type: "library-songs", attributes: { name: "Snow", artistName: "Winter" } };
    responses.push({
      data: [first, linked, local, { ...first, type: "library-music-videos" }, {}, first],
      next: tracks + "?offset=100",
    });
    const page = await getPlaylistTracks("p.my-list");
    assert.equal(page.unavailable, 2);
    assert.deepEqual(page.songs.map(song => song.id), ["123", "456", "library:i.mine", "123"]);
    assert.equal(page.songs[0].artwork, thumbnail);
    assert.equal(page.songs[0].localOnly, undefined);
    assert.deepEqual(page.songs[1], {
      id: "456", title: "Rain", artist: "Night", durationMs: 180000, album: "Clouds", isrc: "USAAA0100001", artwork: undefined,
    });
    assert.equal(page.songs[2].localOnly, true);
    assert.ok(page.next);
    responses.push({ data: [catalog], next: "https://example.org/v1/me/library/playlists?offset=200" });
    const second = await getPlaylistTracks("p.my-list", page.next);
    assert.deepEqual(second.songs, [page.songs[1]]);
    assert.equal(second.next, undefined);
    assert.deepEqual(requests.at(-1), { path: tracks, params: { limit: "100", offset: "100" } });
  });

  await t.test("rejects unrelated or unsafe continuations, invalid playlist IDs and a changed account", async () => {
    const count = requests.length;
    await assert.rejects(getLibraryPlaylists(tracks + "?offset=1"), /Invalid/);
    await assert.rejects(getLibraryPlaylists(playlists + "?offset=-1"), /Invalid/);
    await assert.rejects(getPlaylistTracks("p.other", tracks + "?offset=2"), /Invalid/);
    await assert.rejects(getPlaylistTracks("../songs"), /Invalid/);
    owner = "someone-else";
    await assert.rejects(getPlaylistTracks("p.my-list"), /Reconnect/);
    assert.equal(requests.length, count);
  });
});
