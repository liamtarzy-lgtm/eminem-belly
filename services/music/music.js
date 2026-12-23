import { importPKCS8, jwtVerify, SignJWT } from "jose";

const team = "liamtarzy-1518s-projects";
export const issuer = "https://oidc.vercel.com/" + team;
const subject = "owner:" + team + ":project:eminem-belly:environment:production";
const audience = "https://songranker-musickit.vercel.app";
const origins = new Set(["https://songranker.com", "https://www.songranker.com"]);
const headers = { "Cache-Control": "private, no-store" };
const fail = status => new Response(null, { status, headers });

// Accept only the production project's service-specific Vercel identity.
// No listener credentials, track data or user-supplied claims are needed.
export async function issue(request, keys, env) {
  if (request.method !== "POST") return fail(405);
  const origin = request.headers.get("Origin");
  if (!origins.has(origin)) return fail(403);
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return fail(401);
  try {
    await jwtVerify(authorization.slice(7), keys, {
      issuer, subject, audience, algorithms: ["RS256"], requiredClaims: ["exp", "iat"],
    });
  } catch {
    return fail(401);
  }

  try {
    const teamId = env.APPLE_MUSIC_TEAM_ID?.trim();
    const keyId = env.APPLE_MUSIC_KEY_ID?.trim();
    if (!teamId || !keyId) return fail(503);
    const key = await importPKCS8(env.APPLE_MUSIC_PRIVATE_KEY.replace(/\\n/g, "\n"), "ES256");
    const token = await new SignJWT({ origin: [origin] })
      .setProtectedHeader({ alg: "ES256", kid: keyId })
      .setIssuer(teamId).setIssuedAt().setExpirationTime("1h").sign(key);
    return Response.json({ token }, { headers });
  } catch {
    return fail(503);
  }
}
