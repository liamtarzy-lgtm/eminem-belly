import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPrivatePlaylist, defaultPlaylistSize, matchPlaylist, parsePlaylistSize, PartialPlaylistError,
} from "@/lib/apple/playlist";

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

test("ranked playlists suggest a short top selection while saved songs default to all", () => {
  for (const [total, expected] of [[0, 0], [1, 1], [7, 7], [30, 10], [55, 15], [80, 20], [100, 25], [200, 25]]) {
    assert.equal(defaultPlaylistSize(total), expected);
    assert.equal(defaultPlaylistSize(total, true), total);
  }
});

test("custom playlist counts allow any whole number from one through the full list", () => {
  for (const count of [1, 10, 15, 17, 25, 30, 101, 200]) {
    assert.equal(parsePlaylistSize(String(count), 200), count);
  }
  for (const invalid of ["", "0", "-1", "1.5", "1e2", "12 songs", "201"]) {
    assert.equal(parsePlaylistSize(invalid, 200), null);
  }
  assert.equal(parsePlaylistSize("1", 0), null);
});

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

test("White Keys recovers from a 3.1-second timing discrepancy and exports around a missing song", async () => {
  const single = track("1852536738", "White Keys", "Dominic Fike", 144101);
  const album = track("6805707176", "WHITE KEYS", "Dominic Fike", 144101);
  const songs = [
    { title: "WHITE KEYS", artist: "Dominic Fike", durationMs: 141000, deezerId: 3651959272 },
    { title: "Unavailable", artist: "Artist" },
    { title: "WHITE KEYS", artist: "Dominic Fike", album: "HOW TO QUIT SMOKING", durationMs: 144000, deezerId: 4375285451 },
  ];
  const posted: string[] = [];
  const api = {
    ...mock(async (path, params, options) => {
      if (path === "/v1/me/library/playlists") {
        const { relationships } = JSON.parse(options!.body);
        posted.push(...relationships.tracks.data.map((t: { id: string }) => t.id));
        return playlist;
      }
      assert.equal(path, "/v1/catalog/ca/search");
      if (params?.term === "Unavailable Artist") return { results: {} };
      return { results: { songs: { data: [
        { ...album, attributes: { ...album.attributes, albumName: "HOW TO QUIT SMOKING", isrc: "USQX92605004" } },
        { ...single, attributes: { ...single.attributes, albumName: "White Keys - Single", isrc: "USQX92506204" } },
      ] } } };
    }),
    recordingCodes: async (ids: number[]) => {
      assert.deepEqual(ids, [3651959272]);
      return { 3651959272: "USQX92506204" };
    },
  };
  const progress: number[] = [];
  const matches = await matchPlaylist(songs, n => progress.push(n), undefined, api);
  assert.deepEqual(matches, [single.id, null, album.id]);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(posted, []);
  await createPrivatePlaylist("Favorites", matches.filter((id): id is string => !!id), api);
  assert.deepEqual(posted, [single.id, album.id]);
});

test("direct Apple recording lookups still require the right code, credits, version and playback rights", async () => {
  const code = "USQX92506204";
  const songs = ["Song", "Other", "Live", "Guest (feat. A)", "Preview", "Different code"].map(
    (title, i) => ({ title, artist: "Artist", deezerId: i + 1 }),
  );
  const api = {
    ...mock(async (path, params) => {
      if (path.endsWith("/search")) return { results: {} };
      assert.equal(path, "/v1/catalog/ca/songs");
      assert.deepEqual(params, { "filter[isrc]": code });
      const hits = [
        track("1", "Song"), track("2", "Other", "Wrong artist"), track("3", "Live (Live)"),
        track("4", "Guest (feat. B)"), track("5", "Preview"), track("6", "Different code"),
      ];
      return { data: hits.map(t => ({ ...t, attributes: {
        ...t.attributes, isrc: t.id === "6" ? "USQX92605004" : code,
        playParams: t.id === "5" ? undefined : t.attributes.playParams,
      } })) };
    }),
    recordingCodes: async (ids: number[]) => Object.fromEntries(ids.map(id => [id, code])),
  };
  assert.deepEqual(await matchPlaylist(songs, () => {}, undefined, api), ["1", null, null, null, null, null]);
});

test("an unavailable recording lookup keeps the other matches and reports progress once per song", async () => {
  const sizes: number[] = [];
  const api = {
    ...mock(async path => path.endsWith("/songs") ? { data: [track("1", "Available")] } : { results: {} }),
    recordingCodes: async (ids: number[]) => { sizes.push(ids.length); throw new Error("Offline"); },
  };
  const songs = Array.from({ length: 26 }, (_, i) => ({ title: "Unavailable", artist: "Artist", deezerId: i + 1 }));
  const progress: number[] = [];
  const result = await matchPlaylist([{ title: "Available", artist: "Artist", appleId: 1 }, ...songs],
    n => progress.push(n), undefined, api);
  assert.deepEqual(result, ["1", ...Array(26).fill(null)]);
  assert.deepEqual(sizes, [25, 1]);
  assert.deepEqual(progress, result.map((_, i) => i + 1));
});

test("an unavailable Apple ISRC search leaves the verified songs available", async () => {
  const api = {
    ...mock(async (path, params) => {
      if (params?.["filter[isrc]"]) throw new Error("Unavailable");
      if (path.endsWith("/songs")) return { data: [track("1", "Available")] };
      return { results: {} };
    }),
    recordingCodes: async () => ({ 2: "USQX92506204" }),
  };
  const songs = [
    { title: "Missing", artist: "Artist", deezerId: 2 },
    { title: "Available", artist: "Artist", appleId: 1 },
  ];
  assert.deepEqual(await matchPlaylist(songs, () => {}, undefined, api), [null, "1"]);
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
  assert.deepEqual(await createPrivatePlaylist(" My picks ", ids, api), {
    id: "p.123", url: "https://music.apple.com/library/playlist/p.123",
  });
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
    assert.equal(error.url, "https://music.apple.com/library/playlist/p.123");
    assert.equal(error.added, 200);
    assert.equal(error.total, 401);
    return true;
  });
  assert.equal(calls, 3);
  await assert.rejects(createPrivatePlaylist("My songs", ids, api), /Check Apple Music/);
  assert.equal(calls, 4);
});

test("a response reporting a public playlist stops all appends", async () => {
  const ids = Array.from({ length: 110 }, (_, i) => String(i + 1));
  let calls = 0;
  const api = mock(async () => {
    calls++;
    return { data: [{ ...playlist.data[0], attributes: { isPublic: true } }] };
  });
  await assert.rejects(createPrivatePlaylist("Test", ids, api), /public playlist/);
  assert.equal(calls, 1);
});

test("private playlists open in the listener's library when Apple omits a usable URL", async () => {
  const id = "p.RB1AAkGsv74Zkl";
  const link = (url?: string | null) => mock(async () => ({
    data: [{ ...playlist.data[0], id, attributes: { isPublic: false, url } }],
  }));
  const supplied = `https://music.apple.com/us/library/playlist/${id}`;
  assert.equal((await createPrivatePlaylist("Test", ["1"], link(supplied))).url, supplied);
  for (const url of [undefined, null, "", "https://music.apple.com.example.org/", "javascript:alert(1)"]) {
    const result = await createPrivatePlaylist("Test", ["1"], link(url));
    assert.equal(result.url, `https://music.apple.com/library/playlist/${id}`);
  }
});

test("an invalid library ID cannot create a playlist link or trigger another write", async () => {
  let calls = 0;
  const api = mock(async () => {
    calls++;
    return { data: [{ ...playlist.data[0], id: "../other" }] };
  });
  await assert.rejects(createPrivatePlaylist("Test", Array(101).fill("1"), api), /Check Apple Music/);
  assert.equal(calls, 1);
});
