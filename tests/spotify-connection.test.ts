import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire, Module } from "node:module";
import { test, type TestContext } from "node:test";
import { NextRequest, NextResponse } from "next/server";
import type { Viewer } from "@/lib/session";
import {
  authorize, callbackPath, connectionCookie, finishAuthorization,
  pendingCookie, pendingSeconds, readConnection, sourceSchema, spotifyConfig, spotifyPath,
} from "@/lib/spotify/connection";

const account = "listener";
const origin = "https://app.example.org";
const uri = origin + callbackPath;
const write = "playlist-modify-private";
const read = "playlist-read-private";
const grant = {
  access_token: "test-access", refresh_token: "test-refresh", token_type: "Bearer",
  scope: read + " " + write, expires_in: 7200,
};

function configure(t: TestContext) {
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = {
    ...env, AUTH_SECRET: "spotify-test-only", SPOTIFY_ACCOUNT_IDS: "other, listener ",
    SPOTIFY_CLIENT_ID: "test-client", SPOTIFY_REDIRECT_URI: uri,
  };
  return spotifyConfig(account)!;
}

test("Spotify requires an enabled account, complete configuration and the exact registered callback", t => {
  const config = configure(t);
  assert.deepEqual(config, { clientId: "test-client", origin, uri, secure: true });
  assert.equal(spotifyConfig("listen"), null);
  for (const key of ["SPOTIFY_ACCOUNT_IDS", "SPOTIFY_CLIENT_ID", "SPOTIFY_REDIRECT_URI", "AUTH_SECRET"]) {
    const value = process.env[key];
    delete process.env[key];
    assert.equal(spotifyConfig(account), null);
    process.env[key] = value;
  }
  process.env.SPOTIFY_ACCOUNT_IDS = "*";
  assert.equal(spotifyConfig(""), null);
  assert.deepEqual(spotifyConfig("another"), config);
  for (const invalid of [
    "invalid", uri + "/", uri + "?x=1", uri + "#fragment", origin + "/other",
    "https://user@app.example.org" + callbackPath, "http://app.example.org" + callbackPath,
    "http://localhost:3000" + callbackPath, "http://127.0.0.1" + callbackPath,
  ]) {
    process.env.SPOTIFY_REDIRECT_URI = invalid;
    assert.equal(spotifyConfig(account), null);
  }
  for (const loopback of ["http://127.0.0.1:3000", "http://[::1]:3000"]) {
    process.env.SPOTIFY_REDIRECT_URI = loopback + callbackPath;
    assert.equal(spotifyConfig(account)?.secure, false);
  }
});

test("only the library, saved list, overall ranking and artist rankings can be return destinations", () => {
  for (const value of ["library", "saved", "all", "a:42"]) assert.ok(sourceSchema.safeParse(value).success);
  for (const value of ["", "a:0", "a:-1", "a:01", "a:3&next=/", "https://other.example", "//other", null]) {
    assert.ok(!sourceSchema.safeParse(value).success);
  }
  assert.equal(spotifyPath("library"), "/spotify");
  assert.equal(spotifyPath("a:42"), "/spotify?export=a%3A42");
});

test("Spotify authorization pairs an S256 challenge with its verifier and scopes a short session to the viewer and app", async t => {
  const config = configure(t);
  const start = await authorize(config, account, "library");
  const url = new URL(start.url);
  const params = url.searchParams;
  assert.equal(url.origin + url.pathname, "https://accounts.spotify.com/authorize");
  assert.equal(params.get("client_id"), config.clientId);
  assert.equal(params.get("redirect_uri"), uri);
  assert.equal(params.get("response_type"), "code");
  assert.equal(params.get("scope"), grant.scope);
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.has("code_verifier"), false);
  const state = params.get("state")!;
  assert.ok(state.length >= 32);
  const second = new URL((await authorize(config, account, "all")).url);
  assert.equal(second.searchParams.get("scope"), write);
  assert.notEqual(second.searchParams.get("state"), state);
  assert.notEqual(second.searchParams.get("code_challenge"), params.get("code_challenge"));
  const exchange = t.mock.method(globalThis, "fetch", async () => Response.json(grant));
  const callback = new URLSearchParams({ code: "test-code", state });
  const result = await finishAuthorization(config, account, start.cookie, callback);
  assert.ok(result?.value);
  assert.equal(result.source, "library");
  assert.equal(result.maxAge, 3600);
  assert.equal(exchange.mock.callCount(), 1);
  const [target, options] = exchange.mock.calls[0].arguments;
  assert.equal(target, "https://accounts.spotify.com/api/token");
  assert.equal(options?.method, "POST");
  assert.equal(options?.cache, "no-store");
  assert.equal(options?.redirect, "error");
  assert.ok(options?.signal);
  const body = options.body;
  assert.ok(body instanceof URLSearchParams);
  const verifier = body.get("code_verifier")!;
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.equal(createHash("sha256").update(verifier).digest("base64url"), params.get("code_challenge"));
  assert.deepEqual(Object.fromEntries(body), {
    grant_type: "authorization_code", code: "test-code", client_id: config.clientId,
    redirect_uri: uri, code_verifier: verifier,
  });
  const session = await readConnection(account, result.value);
  assert.ok(session?.connectionId);
  assert.deepEqual(session, { sub: account, token: grant.access_token, read: true, connectionId: session.connectionId });
  assert.ok(!result.value.includes(grant.access_token));
  assert.equal(await readConnection("other", result.value), null);
  assert.equal(await readConnection(account, start.cookie), null);
  assert.equal(await readConnection(account), null);
  process.env.SPOTIFY_ACCOUNT_IDS = "other";
  assert.equal(await readConnection(account, result.value), null);
  process.env.SPOTIFY_ACCOUNT_IDS = account;
  process.env.SPOTIFY_CLIENT_ID = "another-app";
  assert.equal(await readConnection(account, result.value), null);
  process.env.SPOTIFY_CLIENT_ID = config.clientId;
  process.env.SPOTIFY_REDIRECT_URI = "https://preview.example.org" + callbackPath;
  assert.equal(await readConnection(account, result.value), null);
});

test("a missing or mismatched sign-in and a denied request never exchange a code", async t => {
  const config = configure(t);
  const { cookie, url } = await authorize(config, account, "saved");
  const state = new URL(url).searchParams.get("state")!;
  const exchange = t.mock.method(globalThis, "fetch", async () => Response.json(grant));
  const params = new URLSearchParams({ state, code: "test-code" });
  for (const missing of [undefined, "unavailable"]) {
    assert.equal(await finishAuthorization(config, account, missing, params), null);
  }
  assert.equal(await finishAuthorization(config, "other", cookie, params), null);
  assert.equal(await finishAuthorization(config, account, cookie, new URLSearchParams({ code: "test-code" })), null);
  assert.equal(await finishAuthorization(config, account, cookie, new URLSearchParams({ state: "other", code: "test-code" })), null);
  params.set("error", "access_denied");
  assert.deepEqual(await finishAuthorization(config, account, cookie, params), { source: "saved", error: "canceled" });
  assert.equal(exchange.mock.callCount(), 0);
});

test("token exchange rejects missing permissions, bad grants and failed responses without exposing details", async t => {
  const config = configure(t);
  const responses = [
    Response.json({ ...grant, scope: read }), Response.json({ ...grant, scope: write }),
    Response.json({ ...grant, token_type: "other" }), Response.json({ ...grant, expires_in: 0 }),
    Response.json({ ...grant, access_token: "x".repeat(4000) }), new Response("private", { status: 403 }),
    new Response("invalid"), new Error("private"),
  ];
  const exchange = t.mock.method(globalThis, "fetch", async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  const count = responses.length;
  for (let i = 0; i < count; i++) {
    const { cookie, url } = await authorize(config, account, "library");
    const state = new URL(url).searchParams.get("state")!;
    const result = await finishAuthorization(config, account, cookie, new URLSearchParams({ state, code: "test-code" }));
    assert.deepEqual(result, { source: "library", error: "failed" });
  }
  assert.equal(exchange.mock.callCount(), count);
});

test("Spotify actions and callback use the current request, viewer and connection", async t => {
  const config = configure(t);
  const jar = new NextResponse().cookies;
  let viewer: Viewer | null = { userId: account, isGuest: false };
  const headers = new Headers({ origin });
  // Supply the Next request context without starting a server or loading the
  // app database. Exercise the actual route, actions, cookies and Auth.js.
  const modules = createRequire(import.meta.url);
  function stub(name: string, exports: object) {
    const path = modules.resolve(name);
    const original = modules.cache[path];
    modules.cache[path] = Object.assign(new Module(path), { exports, loaded: true });
    t.after(() => { modules.cache[path] = original; });
  }
  stub("@/lib/session", { getViewer: async () => viewer });
  stub("next/headers", { headers: async () => headers, cookies: async () => jar });
  stub("next/navigation", { redirect(url: string) { throw new Error(url); } });
  const actions = await import("@/lib/spotify/actions");
  const { GET } = await import("@/app/api/spotify/callback/route");
  const exchange = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ...grant, scope: write, expires_in: 300 }));

  function callback(query: string, cookie = "", target = uri) {
    const req = new NextRequest(target + "?" + query, { headers: { host: new URL(target).host } });
    if (cookie) req.cookies.set(pendingCookie, cookie);
    return GET(req);
  }

  await t.test("the callback requires the configured scheme, host, port and a signed-in listener", async () => {
    assert.equal((await callback("", "", uri.replace("https:", "http:"))).status, 403);
    assert.equal((await callback("", "", uri.replace("app.", "other."))).status, 403);
    for (const host of ["127.0.0.1", "[::1]"]) {
      const local = `http://${host}:3000`;
      process.env.SPOTIFY_REDIRECT_URI = local + callbackPath;
      const res = await callback("", "", local + callbackPath);
      assert.equal(res.headers.get("location"), local + "/spotify?issue=expired");
      assert.equal((await callback("", "", local.replace("3000", "3001") + callbackPath)).status, 403);
      assert.equal((await callback("", "", "http://localhost:3000" + callbackPath)).status, 403);
    }
    process.env.SPOTIFY_REDIRECT_URI = uri;
    viewer = null;
    assert.equal((await callback("")).status, 403);
    viewer = { userId: account, isGuest: true };
    assert.equal((await callback("")).status, 403);
    viewer = { userId: account, isGuest: false };
    assert.equal(exchange.mock.callCount(), 0);
  });

  await t.test("a canceled callback clears only the pending cookie and redirects to a clean list URL", async () => {
    const { cookie, url } = await authorize(config, account, "a:42");
    const state = new URL(url).searchParams.get("state");
    const res = await callback(`state=${state}&error=access_denied&error_description=private`, cookie);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), origin + "/spotify?export=a%3A42&issue=canceled");
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.ok(res instanceof NextResponse);
    assert.equal(res.cookies.get(pendingCookie)?.maxAge, 0);
    assert.equal(res.cookies.get(connectionCookie), undefined);
    assert.equal(exchange.mock.callCount(), 0);
  });

  await t.test("only a valid same-origin action can start an export connection and it cannot read playlists", async () => {
    await assert.rejects(actions.connectSpotify("other", "all"), { message: "/spotify" });
    await assert.rejects(actions.connectSpotify(account, "//example.org"), { message: "/spotify" });
    headers.set("origin", "https://preview.example.org");
    await assert.rejects(actions.connectSpotify(account, "saved"), { message: "/spotify?issue=origin" });
    assert.equal(jar.get(pendingCookie), undefined);
    headers.set("origin", origin);
    let state = "";
    await assert.rejects(actions.connectSpotify(account, "saved"), error => {
      assert.ok(error instanceof Error);
      state = new URL(error.message).searchParams.get("state")!;
      return !!state;
    });
    const pending = jar.get(pendingCookie)!;
    assert.equal(pending.maxAge, pendingSeconds);
    const res = await callback(`code=test-code&state=${state}`, pending.value);
    assert.equal(res.headers.get("location"), origin + "/spotify?export=saved");
    assert.ok(res instanceof NextResponse);
    const cookie = res.cookies.get(connectionCookie)!;
    assert.equal(cookie.maxAge, 300);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.secure, true);
    assert.equal(cookie.path, "/");
    assert.equal(cookie.sameSite, "lax");
    jar.set(cookie);
    const session = await readConnection(account, cookie.value);
    assert.ok(session && !session.read);
    const song = { title: "Title", artist: "Artist" };
    assert.ok("error" in await actions.spotifyPlaylists(account, session.connectionId, 0));
    assert.ok("error" in await actions.spotifyMatch("other", session.connectionId, [song]));
    assert.ok("error" in await actions.spotifyCreate(account, "previous", "Test", ["A".repeat(22)]));
    assert.equal(exchange.mock.callCount(), 1);
    await assert.rejects(actions.disconnectSpotify(account, "saved"), { message: "/spotify?export=saved" });
    assert.ok(!jar.get(connectionCookie)?.value && !jar.get(pendingCookie)?.value);
  });

  await t.test("a library grant missing read permission returns a clean error without establishing a session", async () => {
    const { cookie, url } = await authorize(config, account, "library");
    const state = new URL(url).searchParams.get("state");
    const res = await callback(`code=test-code&state=${state}`, cookie);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), origin + "/spotify?issue=failed");
    assert.ok(res instanceof NextResponse);
    assert.equal(res.cookies.get(pendingCookie)?.maxAge, 0);
    assert.equal(res.cookies.get(connectionCookie), undefined);
  });
});
