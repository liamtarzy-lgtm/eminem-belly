import { allowedMusicOrigin, appleMusicEnabled, developerToken, musicStatus } from "@/lib/apple/developer";
import { getViewer } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function HEAD(request: Request) {
  const status = await musicStatus(new URL(request.url).origin);
  return new Response(null, { status, headers });
}

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  if (!appleMusicEnabled() || !allowedMusicOrigin(origin)) return new Response(null, { status: 404, headers });
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return new Response(null, { status: 401, headers });
  try {
    return Response.json({ token: await developerToken(origin), accountId: viewer.userId }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
