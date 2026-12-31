import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { mobileSessions: sessions, users } = schema;
const now = () => Math.floor(Date.now() / 1000);
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
export const mobileValue = /^[A-Za-z0-9_-]{43}$/;

// The app uses an independent, revocable credential. No website cookie,
// Google token, or database credential needs to leave the web server.
export async function issueMobileCode(userId: string, challenge: string) {
  if (!userId || userId.startsWith("guest_") || !mobileValue.test(challenge)) return null;
  const code = random();
  const time = now();
  // An authenticated approval is the first possible use of this additive
  // table, including when upgrading a database created before the app.
  const results = await db.batch([
    db.run(sql`CREATE TABLE IF NOT EXISTS mobile_sessions (
      digest TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      challenge TEXT,
      expires_at INTEGER NOT NULL
    )`),
    db.run(sql`CREATE INDEX IF NOT EXISTS mobile_sessions_expiry_idx ON mobile_sessions(expires_at)`),
    db.delete(sessions).where(lte(sessions.expiresAt, time)),
    db.run(sql`INSERT INTO mobile_sessions (digest, user_id, challenge, expires_at)
      SELECT ${digest(code)}, id, ${challenge}, ${time + 90} FROM users
      WHERE id = ${userId} AND email IS NOT NULL`),
  ]);
  return results[3].rowsAffected === 1 ? code : null;
}

// A single conditional UPDATE consumes the authorization code exactly once,
// even if two requests arrive together. The verifier never enters a URL.
export async function redeemMobileCode(code: string, verifier: string) {
  if (!mobileValue.test(code) || !mobileValue.test(verifier)) return null;
  const token = random();
  const time = now();
  const result = await db.update(sessions)
    .set({ digest: digest(token), challenge: null, expiresAt: time + 30 * 86400 })
    .where(and(
      eq(sessions.digest, digest(code)), eq(sessions.challenge, digest(verifier)),
      gt(sessions.expiresAt, time)
    )).run().catch(ifUninitialized);
  return result?.rowsAffected === 1 ? token : null;
}

function ifUninitialized(error: unknown): null {
  // Fresh databases have no credentials until an account approves a phone.
  for (let item = error, i = 0; item instanceof Error && i < 4; item = item.cause, ++i) {
    if (/no such table: (?:main\.)?mobile_sessions\b/i.test(item.message)) return null;
  }
  throw error;
}

function credential(request: Request) {
  const match = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i);
  return match ? and(eq(sessions.digest, digest(match[1])), isNull(sessions.challenge)) : null;
}

export async function mobileAccount(request: Request) {
  const match = credential(request);
  if (!match) return null;
  const user = await db.select({ id: users.id, name: users.name, email: users.email })
    .from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(match, gt(sessions.expiresAt, now()))).get().catch(ifUninitialized);
  return user?.email && !user.id.startsWith("guest_") ? user : null;
}

export async function revokeMobileSession(request: Request) {
  const match = credential(request);
  if (match) await db.delete(sessions).where(match).run().catch(ifUninitialized);
}
