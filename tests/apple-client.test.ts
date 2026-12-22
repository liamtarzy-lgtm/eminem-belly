import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appleRequest, connectAppleMusic, disconnectAppleMusic, getReplay, getStorefront, prepareAppleMusic,
} from "@/lib/apple/client";

test("MusicKit browser session", async (t) => {
  let viewer = "alice";
  const token = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ token: "test-developer-token", accountId: viewer }));
  const storage = new Map<string, string>();
  const browser = {
    MusicKit: undefined as unknown,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  };
  const requests: unknown[][] = [];
  const responses: unknown[] = [];
  const music = {
    isAuthorized: true, // MusicKit may remember a previous visitor.
    storefrontId: "us",
    authorize: t.mock.fn(async () => {
      music.isAuthorized = true;
      return "test-music-user-token";
    }),
    unauthorize: t.mock.fn(async () => { music.isAuthorized = false; }),
    api: { async music(...args: unknown[]) {
      requests.push(args);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return { data: response };
    } },
  };
  const configure = t.mock.fn(async () => music);
  const scripts: HTMLScriptElement[] = [];
  let blocked = true;
  const dom = Object.assign(new EventTarget(), {
    createElement: () => ({ remove() {} }),
    head: { appendChild(script: HTMLScriptElement) {
      scripts.push(script);
      if (blocked) return script.onerror?.(new Event("error"));
      browser.MusicKit = { configure };
      dom.dispatchEvent(new Event("musickitloaded"));
    } },
  });
  Object.assign(globalThis, { window: browser, document: dom });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
  });

  await t.test("checks the viewer before loading the SDK, retries a failed load and shares configuration", async () => {
    await assert.rejects(prepareAppleMusic("bob"), /couldn’t load/);
    assert.equal(scripts.length, 0);
    await assert.rejects(prepareAppleMusic("alice"), /couldn’t load/);
    blocked = false;
    assert.deepEqual(await Promise.all([prepareAppleMusic("alice"), prepareAppleMusic("alice")]), [false, false]);
    assert.equal(token.mock.callCount(), 3);
    const [path, options] = token.mock.calls[0].arguments;
    assert.equal(path, "/api/apple-music/token");
    assert.equal(options?.cache, "no-store");
    assert.equal(scripts.length, 2);
    assert.equal(scripts[1].src, "https://js-cdn.music.apple.com/musickit/v3/musickit.js");
    assert.equal(configure.mock.callCount(), 1);
    assert.equal(music.unauthorize.mock.callCount(), 1);
    assert.equal(music.authorize.mock.callCount(), 0);
    await assert.rejects(getReplay(), /Reconnect/);
  });

  await t.test("opens Apple authorization on the click and stores only the account marker", async () => {
    const popup = connectAppleMusic();
    assert.equal(music.authorize.mock.callCount(), 1);
    await popup;
    assert.deepEqual([...storage.values()], ["alice"]);
    assert.equal(await prepareAppleMusic("alice"), true);
    assert.equal(await getStorefront(), "us");
    assert.equal(requests.length, 0);
    music.storefrontId = "";
    responses.push({ data: [{ id: "gb" }] });
    assert.equal(await getStorefront(), "gb");
  });

  await t.test("reads nested Replay songs in order and limits artwork and pagination to Apple", async () => {
    function row(id: string, url: string) {
      const attributes = {
        name: "A Song", artistName: "An Artist", albumName: "An Album",
        durationInMillis: 123000, isrc: "USAAA0100001", artwork: { url },
      };
      const song = { type: "songs", id, attributes };
      return { id: "summary", relationships: { song: { data: [song] } } };
    }
    const next = "/v1/me/music-summaries/2025/view/top-songs?offset=1";
    const first = row("123", "https://is1-ssl.mzstatic.com/thumb/{w}x{h}bb.jpg");
    const view = { data: [first, {}, row("bad", "")], next };
    responses.push(
      { data: [{ attributes: { year: 2025 }, views: { "top-songs": view } }] },
      { data: [first, row("456", "https://mzstatic.com.example.org/thumb")], next: "https://example.org" },
    );
    const result = await getReplay();
    assert.equal(result.year, "2025");
    assert.deepEqual(result.songs.map(song => song.id), ["123", "456"]);
    assert.deepEqual(result.songs[0], {
      id: "123", title: "A Song", artist: "An Artist", album: "An Album", durationMs: 123000,
      isrc: "USAAA0100001", artwork: "https://is1-ssl.mzstatic.com/thumb/160x160bb.jpg",
    });
    assert.equal(result.songs[1].artwork, undefined);
    assert.deepEqual(requests.at(-2)?.slice(0, 2), ["/v1/me/music-summaries", {
      "filter[year]": "latest", views: "top-songs", "include[song-period-summaries]": "song",
    }]);
    assert.equal(requests.at(-1)?.[0], next);
    responses.push({ data: [] });
    assert.deepEqual(await getReplay(), { year: "", songs: [] });
    responses.push({});
    await assert.rejects(getReplay(), /couldn’t load Replay/);
  });

  await t.test("wraps a playlist write once and rejects a stale account before any request", async () => {
    const path = "/v1/me/library/playlists";
    const post = { method: "POST" as const, body: "{}" };
    responses.push({ data: [{ id: "playlist" }] });
    assert.deepEqual(await appleRequest(path, undefined, post), { data: [{ id: "playlist" }] });
    assert.deepEqual(requests.at(-1), [path, {}, {
      fetchOptions: { ...post, headers: { "Content-Type": "application/json" } },
    }]);
    const count = requests.length;
    viewer = "bob";
    assert.equal(await prepareAppleMusic("bob"), false);
    await assert.rejects(appleRequest(path, undefined, post), /Reconnect/);
    assert.equal(requests.length, count);
    await connectAppleMusic();
    const owner = [...storage.keys()][0];
    responses.push({ data: [] });
    const pending = getReplay();
    storage.set(owner, "alice");
    await assert.rejects(pending, /Reconnect/);
    await assert.rejects(getReplay(), /Reconnect/);
    assert.equal(requests.length, count + 1);
    storage.set(owner, "bob");
  });

  await t.test("redacts Apple errors, never retries a rejected write and permits explicit reconnect", async () => {
    responses.push(new Error("private-token"), Object.assign(new Error("secret"), { response: { status: 403 } }));
    await assert.rejects(getReplay(), { message: "Apple Music couldn’t complete the request. Please try again." });
    const count = requests.length;
    await assert.rejects(appleRequest("/v1/me/library/playlists", {}, { method: "POST", body: "{}" }), /Reconnect/);
    assert.equal(requests.length, count + 1);
    assert.equal(storage.size, 0);
    assert.equal(await prepareAppleMusic("bob"), false);
    await connectAppleMusic();
    await disconnectAppleMusic();
    assert.equal(music.isAuthorized, false);
    assert.equal(storage.size, 0);
    await assert.rejects(getReplay(), /Reconnect/);
  });
});
