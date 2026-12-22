import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { allowedMusicOrigin, appleMusicEnabled, developerToken } from "@/lib/apple/developer";
import { catalogTrack } from "@/lib/apple/catalog";

test("Apple Music uses a short server token and an origin-bound web token", async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, VERCEL: "1", APPLE_MUSIC_KEY_ID: "KEYEXAMPLE", APPLE_MUSIC_TEAM_ID: "TEAMEXAMPL" };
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
