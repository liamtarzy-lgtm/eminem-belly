import "server-only";
import { getVercelOidcToken } from "@vercel/oidc";
import { createPrivateKey, sign } from "node:crypto";
import { readFile } from "node:fs/promises";

export const catalogOrigin = "https://songranker.com";
const webOrigins = new Set([catalogOrigin, "https://www.songranker.com"]);
const service = "https://songranker-musickit.vercel.app";

function usesMusicService() {
  return process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production" &&
    !process.env.APPLE_MUSIC_PRIVATE_KEY;
}

export function appleMusicEnabled() {
  return usesMusicService() || !!(process.env.APPLE_MUSIC_TEAM_ID && process.env.APPLE_MUSIC_KEY_ID &&
    (process.env.APPLE_MUSIC_PRIVATE_KEY || (!process.env.VERCEL && process.env.APPLE_MUSIC_PRIVATE_KEY_PATH)));
}

export function allowedMusicOrigin(origin: string) {
  return webOrigins.has(origin) ||
    (!process.env.VERCEL && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin));
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

// Use a service-specific identity. No listener data or reusable Vercel
// credentials leave the app. Never follow a redirect with authorization.
async function requestToken(origin: string) {
  const signal = AbortSignal.timeout(7000);
  const identity = await getVercelOidcToken({ audience: service, signal });
  const response = await fetch(service + "/api/token", {
    method: "POST",
    headers: { Authorization: "Bearer " + identity, Origin: origin },
    cache: "no-store", redirect: "error", signal,
  });
  if (!response.ok) throw new Error("MusicKit unavailable");
  const { token } = await response.json();
  if (typeof token !== "string" || !token) throw new Error("Invalid MusicKit response");
  return token;
}

export async function developerToken(origin?: string) {
  if (origin !== undefined && !allowedMusicOrigin(origin)) throw new Error("Invalid MusicKit origin");
  if (usesMusicService()) return requestToken(origin ?? catalogOrigin);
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

// A deployment check can exercise real signing without a listener's session.
// Share only the status for one minute per origin, never the signed value.
const checks = new Map<string, { until: number; status: Promise<number> }>();
export async function musicStatus(origin: string) {
  if (!process.env.VERCEL || !appleMusicEnabled() || !allowedMusicOrigin(origin)) {
    return 404;
  }
  let check = checks.get(origin);
  if (!check || check.until <= Date.now()) {
    check = {
      until: Date.now() + 60_000,
      status: developerToken(origin).then(() => 204, () => 503),
    };
    checks.set(origin, check);
  }
  return check.status;
}
