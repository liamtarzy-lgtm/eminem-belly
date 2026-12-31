import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { encode, decode } from "next-auth/jwt";
import { z } from "zod";

export const pendingCookie = "sr-spotify-pending";
export const connectionCookie = "sr-spotify";
export const callbackPath = "/api/spotify/callback";
export const pendingSeconds = 600;

// Keep the integration private until the intended audience is configured.
// These are SongRanker IDs. Spotify enforces its own app access list too.
export function spotifyConfig(accountId: string) {
  const audience = process.env.SPOTIFY_ACCOUNT_IDS?.split(",").map(id => id.trim());
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const uri = process.env.SPOTIFY_REDIRECT_URI?.trim();
  if (!accountId || !clientId || !uri || !process.env.AUTH_SECRET ||
    !(audience?.includes(accountId) || audience?.includes("*"))) return null;
  let url: URL;
  try { url = new URL(uri); } catch { return null; }
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && !!url.port && ["127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!secure && !local) || uri !== url.origin + callbackPath) return null;
  return { clientId, uri, origin: url.origin, secure };
}
type Config = NonNullable<ReturnType<typeof spotifyConfig>>;

// NextURL normalizes numeric loopback addresses to localhost. Spotify
// requires an exact IP literal, so compare the original Host header.
export function matchesCallback(config: Config, request: Request) {
  const target = new URL(config.uri);
  return new URL(request.url).protocol === target.protocol && request.headers.get("host") === target.host;
}

export const sourceSchema = z.string().regex(/^(library|saved|all|a:[1-9]\d{0,15})$/)
  .refine(value => !value.startsWith("a:") || Number.isSafeInteger(Number(value.slice(2))));
export function spotifyPath(source: string) {
  return source === "library" ? "/spotify" : "/spotify?export=" + encodeURIComponent(source);
}

export function cookieOptions(config: Config, maxAge: number) {
  return { secure: config.secure, httpOnly: true, sameSite: "lax" as const, path: "/", maxAge };
}

// Auth.js encrypts the two browser cookies with independent salts. Only the
// opaque connection ID crosses the Server Component boundary.
const pending = z.object({
  sub: z.string(), state: z.string(), verifier: z.string(), source: sourceSchema,
});
const session = z.object({
  sub: z.string(), connectionId: z.string(), token: z.string(), read: z.boolean(),
});

function options(config: Config, cookie: string) {
  return { secret: process.env.AUTH_SECRET!, salt: cookie + ":" + config.clientId + ":" + config.uri };
}

export async function authorize(config: Config, accountId: string, source: string) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const params = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.uri, response_type: "code", state,
    scope: source === "library" ? "playlist-read-private playlist-modify-private" : "playlist-modify-private",
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const cookie = await encode({
    ...options(config, pendingCookie), maxAge: pendingSeconds,
    token: pending.parse({ sub: accountId, state, verifier, source }),
  });
  return { cookie, url: "https://accounts.spotify.com/authorize?" + params };
}

export async function finishAuthorization(
  config: Config, accountId: string, cookie: string | undefined, params: URLSearchParams,
) {
  const payload = await decode({ ...options(config, pendingCookie), token: cookie }).catch(() => null);
  const result = pending.safeParse(payload);
  if (!result.success || result.data.sub !== accountId || result.data.state !== params.get("state")) return null;
  const { verifier, source } = result.data;
  const code = params.get("code");
  if (!code || params.has("error")) return { source, error: "canceled" } as const;
  try {
    const response = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        grant_type: "authorization_code", code, client_id: config.clientId,
        redirect_uri: config.uri, code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error();
    const data = z.object({
      access_token: z.string().min(1), scope: z.string(), expires_in: z.number().int().positive(),
      token_type: z.string().regex(/^bearer$/i),
    }).parse(await response.json());
    const scopes = data.scope.split(" ");
    const read = scopes.includes("playlist-read-private");
    if (!scopes.includes("playlist-modify-private") || (source === "library" && !read)) throw new Error();
    // Short-lived, per-browser access only. Discard any refresh token.
    const maxAge = Math.min(3600, data.expires_in);
    const value = await encode({
      ...options(config, connectionCookie), maxAge,
      token: { sub: accountId, connectionId: crypto.randomUUID(), token: data.access_token, read },
    });
    if (value.length > 3800) throw new Error();
    return { source, value, maxAge } as const;
  } catch {
    return { source, error: "failed" } as const;
  }
}

export async function readConnection(accountId: string, cookie?: string) {
  const config = spotifyConfig(accountId);
  if (!cookie || !config) return null;
  const payload = await decode({ ...options(config, connectionCookie), token: cookie }).catch(() => null);
  const result = session.safeParse(payload);
  return result.success && result.data.sub === accountId ? result.data : null;
}
