import { test } from "node:test";
import assert from "node:assert/strict";
import { createPrivatePlaylist, matchPlaylist, PartialPlaylistError } from "@/lib/apple/playlist";

type Request = typeof import("@/lib/apple/client").appleRequest;
const mock = (appleRequest: Request) => ({ appleRequest, getStorefront: async () => "ca" });
function track(id: string, name: string, artistName = "Artist", durationInMillis = 120000) {
  return {
    type: "songs", id,
    attributes: { name, artistName, durationInMillis, playParams: { kind: "song", id } },
  };
}
const playlist = {
  data: [{ id: "p.123", type: "library-playlists", attributes: { isPublic: false } }],
};

test("an Apple review checks IDs in batches, handles reordered results and never writes", async () => {
  const sizes: number[] = [];
  const api = mock(async (path, params, options) => {
    assert.equal(path, "/v1/catalog/ca/songs");
    assert.equal(options, undefined);
    const ids = params!.ids.split(",");
    sizes.push(ids.length);
    return { data: ids.reverse().map(id => track(id, "Title " + id)) };
  });
  const songs = Array.from({ length: 218 }, (_, i) => ({
    title: "Title " + (i + 1), artist: "Artist", appleId: i + 1,
  }));
  songs.push(songs[0]);
  const progress: number[] = [];
  assert.deepEqual(await matchPlaylist(songs, n => progress.push(n), undefined, api),
    songs.map(song => String(song.appleId)));
  assert.deepEqual(sizes, [100, 100, 18]);
  assert.deepEqual(progress, songs.map((_, i) => i + 1));
});

test("review replaces stale IDs and skips unavailable, wrong-version, wrong-artist and wrong-guest hits", async () => {
  const api = mock(async (path, params, options) => {
    assert.equal(options, undefined);
    if (path.endsWith("/songs")) return { data: [track("1", "Different title")] };
    assert.equal(path, "/v1/catalog/ca/search");
    assert.equal(params!.types, "songs");
    const data = [
      track("2", "Hit Me Up", "Omar Apollo, Dominic Fike & Kenny Beats", 160000),
      track("3", "Another Song (Live)"),
      track("4", "Another Song", "Artist Jr."),
      track("5", "Another Song", "Artist", 180000),
      track("6", "Credits (feat. Unknown)"),
      { ...track("7", "Preview"), attributes: { name: "Preview", artistName: "Artist" } },
      { ...track("8", "Another Song"), type: "music-videos" },
    ];
    return { results: { songs: { data } } };
  });
  const result = await matchPlaylist([
    { title: "Hit Me Up", artist: "Omar Apollo", appleId: 1, durationMs: 160200 },
    { title: "Another Song", artist: "Artist", appleId: 45, durationMs: 120000 },
    { title: "Credits (feat. Friend)", artist: "Artist" },
    { title: "Preview", artist: "Artist" },
    { title: "Credits (feat. Unknown)", artist: "Artist" },
  ], () => {}, undefined, api);
  assert.deepEqual(result, ["2", null, null, null, "6"]);
});

test("review shares a query across editions and keeps search concurrency bounded", async () => {
  let active = 0, peak = 0, calls = 0;
  const api = mock(async () => {
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--;
    const first = track("1", "Same");
    const second = track("2", "Same");
    return { results: { songs: { data: [
      { ...first, attributes: { ...first.attributes, albumName: "First" } },
      { ...second, attributes: { ...second.attributes, albumName: "Second" } },
    ] } } };
  });
  const songs = ["First", "Second", "Third", "Fourth", "Fifth"].map((album, i) => ({
    title: i < 2 ? "Same" : "Missing " + i, artist: "Artist", album,
  }));
  assert.deepEqual(await matchPlaylist(songs, () => {}, undefined, api), ["1", "2", null, null, null]);
  assert.equal(calls, 4);
  assert(peak <= 3);
});

test("canceling stops searches without publishing a partial review", async () => {
  const controller = new AbortController();
  let calls = 0;
  const api = mock(async () => {
    calls++;
    controller.abort();
    return { results: {} };
  });
  const songs = Array.from({ length: 10 }, (_, i) => ({ title: "Song " + i, artist: "Artist" }));
  await assert.rejects(matchPlaylist(songs, () => assert.fail(), controller.signal, api), { name: "AbortError" });
  assert(calls <= 3);
});

test("only the explicit export creates a private playlist and appends tracks in order", async () => {
  const ids = Array.from({ length: 202 }, (_, i) => String(500 - i));
  const posted: string[] = [];
  const api = mock(async (path, _, options) => {
    assert.equal(options!.method, "POST");
    const body = JSON.parse(options!.body);
    if (!posted.length) {
      assert.equal(path, "/v1/me/library/playlists");
      assert.deepEqual(body.attributes, { name: "My picks", isPublic: false });
    } else assert.equal(path, "/v1/me/library/playlists/p.123/tracks");
    const batch = posted.length ? body.data : body.relationships.tracks.data;
    assert(batch.length <= 100);
    for (const item of batch) {
      assert.equal(item.type, "songs");
      posted.push(item.id);
    }
    return posted.length <= 100 ? playlist : undefined;
  });
  await assert.rejects(createPrivatePlaylist(" ", ids, api));
  await assert.rejects(createPrivatePlaylist("A", [], api));
  await assert.rejects(createPrivatePlaylist("A", ["1", "i.library"], api));
  assert.equal(posted.length, 0);
  assert.deepEqual(await createPrivatePlaylist(" My picks ", ids, api), { id: "p.123" });
  assert.deepEqual(posted, ids);
});

test("failed writes are never blindly repeated, and partial writes show confirmed counts", async () => {
  let calls = 0;
  const ids = Array.from({ length: 401 }, (_, i) => String(i + 1));
  const api = mock(async () => {
    calls++;
    if (calls === 1) return playlist;
    if (calls === 2) return;
    throw new Error("Disconnected");
  });
  await assert.rejects(createPrivatePlaylist("My songs", ids, api), (error) => {
    assert(error instanceof PartialPlaylistError);
    assert.equal(error.id, "p.123");
    assert.equal(error.added, 200);
    assert.equal(error.total, 401);
    return true;
  });
  assert.equal(calls, 3);
  await assert.rejects(createPrivatePlaylist("My songs", ids, api), /Check Apple Music/);
  assert.equal(calls, 4);
});

test("a response reporting a public playlist stops all appends, and links must belong to Apple Music", async () => {
  const ids = Array.from({ length: 110 }, (_, i) => String(i + 1));
  let calls = 0;
  const api = mock(async () => {
    calls++;
    return { data: [{ ...playlist.data[0], attributes: { isPublic: true } }] };
  });
  await assert.rejects(createPrivatePlaylist("Test", ids, api), /public playlist/);
  assert.equal(calls, 1);
  const link = (url: string) => mock(async () => ({
    data: [{ ...playlist.data[0], attributes: { isPublic: false, url } }],
  }));
  const url = "https://music.apple.com/library/playlist/p.123";
  assert.equal((await createPrivatePlaylist("Test", ["1"], link(url))).url, url);
  assert.equal((await createPrivatePlaylist("Test", ["1"], link("https://music.apple.com.example.org/"))).url, undefined);
});
