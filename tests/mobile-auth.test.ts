import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("a browser grant becomes a single revocable device session for the same website user", async t => {
  const folder = await mkdtemp(join(tmpdir(), "mobile-session-"));
  process.env.DATABASE_URL = "file:" + join(folder, "mobile.db");
  delete process.env.TURSO_AUTH_TOKEN;
  const { db, schema } = await import("@/db");
  const { issueMobileCode, mobileAccount, redeemMobileCode } = await import("@/lib/mobile/auth");
  const { POST, DELETE } = await import("@/app/api/mobile/session/route");
  t.after(async () => {
    db.$client.close();
    await rm(folder, { force: true, recursive: true });
  });
  await db.$client.batch([
    "CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, email TEXT)",
    "INSERT INTO users VALUES ('one','Taylor','one@example.org'), ('two','Lee','two@example.org'), ('guest_1',NULL,NULL)",
  ], "write");
  const url = "https://songranker.com/api/mobile/session";
  const random = () => randomBytes(32).toString("base64url");
  const verifier = random();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const bearer = (token: string) => new Request(url, { headers: { Authorization: "Bearer " + token } });
  const redeem = (code: string, proof = verifier) => POST(new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, verifier: proof }),
  }));
  assert.equal(await mobileAccount(bearer(random())), null);
  assert.equal(await redeemMobileCode(random(), verifier), null);
  assert.equal(await issueMobileCode("guest_1", challenge), null);
  assert.equal(await issueMobileCode("one", "invalid"), null);
  assert.equal(await issueMobileCode("missing", challenge), null);
  const code = await issueMobileCode("one", challenge);
  assert.ok(code);
  assert.equal(await mobileAccount(bearer(code)), null);
  assert.equal((await redeem(code, random())).status, 401);
  assert.equal((await redeem(code, "bad")).status, 400);
  const replies = await Promise.all([redeem(code), redeem(code)]);
  assert.deepEqual(replies.map(x => x.status).sort(), [200, 401]);
  const response = replies.find(x => x.ok)!;
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const { token } = await response.json();
  assert.notEqual(token, code);
  assert.equal((await redeem(code)).status, 401);
  assert.deepEqual(await mobileAccount(bearer(token)), { id: "one", name: "Taylor", email: "one@example.org" });
  const otherCode = await issueMobileCode("two", challenge);
  assert.ok(otherCode);
  const otherToken = await redeemMobileCode(otherCode, verifier);
  assert.ok(otherToken);
  const rows = JSON.stringify(await db.select().from(schema.mobileSessions));
  for (const raw of [code, token, verifier, otherCode, otherToken]) assert.equal(rows.includes(raw), false);
  assert.equal((await DELETE(bearer(token))).status, 204);
  assert.equal(await mobileAccount(bearer(token)), null);
  assert.equal((await mobileAccount(bearer(otherToken)))?.id, "two");
  const expiredCode = await issueMobileCode("one", challenge);
  assert.ok(expiredCode);
  await db.update(schema.mobileSessions).set({ expiresAt: 0 });
  assert.equal(await mobileAccount(bearer(otherToken)), null);
  assert.equal((await redeem(expiredCode)).status, 401);
});
