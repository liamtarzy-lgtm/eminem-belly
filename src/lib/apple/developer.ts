import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import { readFile } from "node:fs/promises";

const webOrigins = new Set(["https://songranker.com", "https://www.songranker.com"]);

export function appleMusicEnabled() {
  return !!(process.env.APPLE_MUSIC_TEAM_ID && process.env.APPLE_MUSIC_KEY_ID &&
    (process.env.APPLE_MUSIC_PRIVATE_KEY || (!process.env.VERCEL && process.env.APPLE_MUSIC_PRIVATE_KEY_PATH)));
}

export function allowedMusicOrigin(origin: string) {
  return webOrigins.has(origin) ||
    (!process.env.VERCEL && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin));
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

// Only send origin-bound tokens to MusicKit on the web. Requests to Apple's
// catalog from the server use a separate, short-lived token.
export async function developerToken(origin?: string) {
  if (origin !== undefined && !allowedMusicOrigin(origin)) throw new Error("Invalid MusicKit origin");
  const team = process.env.APPLE_MUSIC_TEAM_ID?.trim();
  const keyId = process.env.APPLE_MUSIC_KEY_ID?.trim();
  const localFile = !process.env.VERCEL && process.env.APPLE_MUSIC_PRIVATE_KEY_PATH;
  const pem = process.env.APPLE_MUSIC_PRIVATE_KEY?.replace(/\\n/g, "\n") ||
    (localFile && await readFile(/* turbopackIgnore: true */ localFile, "utf8"));
  if (!pem || !team || !keyId) throw new Error("MusicKit is not configured");
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("Invalid MusicKit key");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "ES256", kid: keyId });
  const claims = encode({
    iss: team, iat: now, exp: now + (origin ? 3600 : 300),
    ...(origin ? { origin: [origin] } : {}),
  });
  const payload = header + "." + claims;
  const signature = sign("sha256", Buffer.from(payload), { key, dsaEncoding: "ieee-p1363" });
  return payload + "." + signature.toString("base64url");
}
