import assert from "node:assert/strict";
import { test } from "node:test";
import { exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { issue, issuer } from "../music.js";

const identity = await generateKeyPair("RS256");
const media = await generateKeyPair("ES256", { extractable: true });
const env = {
  APPLE_MUSIC_TEAM_ID: "TESTTEAM",
  APPLE_MUSIC_KEY_ID: "TESTKEY",
  APPLE_MUSIC_PRIVATE_KEY: await exportPKCS8(media.privateKey),
};
const origin = "https://songranker.com";
const service = "https://songranker-musickit.vercel.app";
const prod = "owner:liamtarzy-1518s-projects:project:eminem-belly:environment:production";
const claims = { iss: issuer, sub: prod, aud: service, exp: Math.floor(Date.now() / 1000) + 60 };
const sign = (overrides = {}, pair = identity) => new SignJWT({ ...claims, ...overrides })
  .setProtectedHeader({ alg: "RS256" }).setIssuedAt().sign(pair.privateKey);
function call(token, site = origin, config = env, method = "POST") {
  const headers = { Origin: site };
  if (token) headers.Authorization = "Bearer " + token;
  return issue(new Request(service + "/api/token", { method, headers }), identity.publicKey, config);
}

test("issues only a one-hour Apple token bound to an approved site", async () => {
  for (const site of [origin, "https://www.songranker.com"]) {
    const response = await call(await sign(), site);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    const { token } = await response.json();
    const { payload, protectedHeader } = await jwtVerify(token, media.publicKey, {
      issuer: "TESTTEAM", algorithms: ["ES256"],
    });
    assert.equal(protectedHeader.kid, "TESTKEY");
    assert.deepEqual(payload.origin, [site]);
    assert.equal(payload.exp - payload.iat, 3600);
  }
});

test("rejects anonymous, other teams, other projects, previews, wrong audiences and stale identities", async () => {
  const tokens = [null, "invalid", await sign({}, await generateKeyPair("RS256")),
    await sign({ iss: "https://oidc.vercel.com/other" }),
    await sign({ sub: prod.replace("eminem-belly", "other-project") }),
    await sign({ sub: prod.replace("production", "preview") }),
    await sign({ aud: "https://vercel.com/liamtarzy-1518s-projects" }),
    await sign({ exp: 1 }), await sign({ exp: undefined })];
  for (const token of tokens) {
    const response = await call(token);
    assert.equal(response.status, 401);
    assert.equal(await response.text(), "");
  }
});

test("rejects unrelated origins, GET requests and missing configuration", async () => {
  const token = await sign();
  assert.equal((await call(token, origin + ".example.com")).status, 403);
  assert.equal((await call(token, "http://localhost:3000")).status, 403);
  assert.equal((await call(token, origin, env, "GET")).status, 405);
  assert.equal((await call(token, origin, {})).status, 503);
});
