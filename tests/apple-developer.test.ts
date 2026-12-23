import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { allowedMusicOrigin, appleMusicEnabled, developerToken, musicStatus } from "@/lib/apple/developer";
import { catalogTrack } from "@/lib/apple/catalog";

test("Apple Music uses a short server token and an origin-bound web token", async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, VERCEL: "1", VERCEL_ENV: "preview", APPLE_MUSIC_KEY_ID: "KEYEXAMPLE", APPLE_MUSIC_TEAM_ID: "TEAMEXAMPL" };
  delete process.env.APPLE_MUSIC_PRIVATE_KEY;
  process.env.APPLE_MUSIC_PRIVATE_KEY_PATH = "/local-only";
  assert.equal(appleMusicEnabled(), false);
  assert.equal(allowedMusicOrigin("http://localhost:3000"), false);
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  process.env.APPLE_MUSIC_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replaceAll("\n", "\\n");
  assert.equal(appleMusicEnabled(), true);
  await assert.rejects(developerToken("https://songranker.com.example.org"));
  const origin = "https://songranker.com";
  const [header, claims, signature] = (await developerToken(origin)).split(".");
  const decode = (value: string) => JSON.parse(Buffer.from(value, "base64url").toString());
  assert.deepEqual(decode(header), { alg: "ES256", kid: "KEYEXAMPLE" });
  assert.equal(decode(claims).iss, "TEAMEXAMPL");
  assert.deepEqual(decode(claims).origin, [origin]);
  assert.equal(decode(claims).exp - decode(claims).iat, 3600);
  assert(verify("sha256", Buffer.from(header + "." + claims),
    { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
  const token = decode((await developerToken()).split(".")[1]);
  assert.equal(token.exp - token.iat, 300);
  assert.equal(token.origin, undefined);
  delete process.env.VERCEL;
  assert(allowedMusicOrigin("http://127.0.0.1:3791"));
  assert(!allowedMusicOrigin("http://localhost.other-site.test:1234"));

  const lookup = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.music.apple.com/v1/catalog/us/songs/42");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).has("Music-User-Token"), false);
    return Response.json({ data: [{ id: "43", type: "songs", attributes: { name: "Other", artistName: "Artist" } }] });
  });
  assert.equal(await catalogTrack("../me", "42"), null);
  assert.equal(await catalogTrack("us", "42?another=1"), null);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(await catalogTrack("us", "42"), null);
  assert.equal(lookup.mock.callCount(), 1);
});

test("only production exchanges its Vercel identity for a MusicKit token, without listener data", async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, VERCEL: "1", VERCEL_ENV: "preview" };
  delete process.env.APPLE_MUSIC_PRIVATE_KEY;
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
  const claims = { exp: Math.floor(Date.now() / 1000) + 3600 };
  const platform = "test." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".test";
  process.env.VERCEL_OIDC_TOKEN = platform;
  assert.equal(appleMusicEnabled(), false);
  process.env.VERCEL_ENV = "production";
  assert.equal(appleMusicEnabled(), true);
  const service = "https://songranker-musickit.vercel.app";
  const origin = "https://songranker.com";
  let unavailable = false;
  const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "https://oidc.vercel.com/~token") {
      assert.deepEqual(JSON.parse(String(init.body)), { token: platform, aud: service });
      return Response.json({ token: "service-only" });
    }
    if (url === service + "/api/token") {
      assert.equal(init.method, "POST");
      assert.equal(init.body, undefined);
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.deepEqual(init.headers, { Authorization: "Bearer service-only", Origin: unavailable ? "https://www.songranker.com" : origin });
      return unavailable ? new Response(null, { status: 401 }) : Response.json({ token: "apple" });
    }
    assert.equal(url, "https://api.music.apple.com/v1/catalog/us/songs/42");
    assert.deepEqual(init.headers, { Authorization: "Bearer apple", Origin: origin });
    return Response.json({ data: [{ id: "42", type: "songs", attributes: { name: "Song", artistName: "Artist" } }] });
  });
  await assert.rejects(developerToken("http://localhost:3000"));
  assert.equal(requests.mock.callCount(), 0);
  assert.equal(await developerToken(origin), "apple");
  assert.equal((await catalogTrack("us", "42"))?.title, "Song");
  assert.equal(await musicStatus(origin), 204);
  const count = requests.mock.callCount();
  assert.equal(await musicStatus(origin), 204);
  assert.equal(await musicStatus("https://other.example.com"), 404);
  assert.equal(requests.mock.callCount(), count);
  unavailable = true;
  assert.equal(await musicStatus("https://www.songranker.com"), 503);
  await assert.rejects(developerToken("https://www.songranker.com"), /MusicKit unavailable/);
});
