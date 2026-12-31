import { NextRequest, NextResponse } from "next/server";
import { getViewer } from "@/lib/session";
import {
  connectionCookie, cookieOptions, finishAuthorization, matchesCallback, pendingCookie, spotifyConfig, spotifyPath,
} from "@/lib/spotify/connection";

export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  const config = viewer && !viewer.isGuest && spotifyConfig(viewer.userId);
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!viewer || !config || !matchesCallback(config, request)) {
    return new Response("Return to SongRanker and sign in again to connect Spotify.", { status: 403, headers });
  }
  const result = await finishAuthorization(
    config, viewer.userId, request.cookies.get(pendingCookie)?.value, request.nextUrl.searchParams,
  );
  const url = new URL(spotifyPath(result?.source ?? "library"), config.origin);
  if (!result || result.error) url.searchParams.set("issue", result?.error ?? "expired");
  const response = NextResponse.redirect(url, { headers, status: 303 });
  response.cookies.set(pendingCookie, "", cookieOptions(config, 0));
  if (result?.value) response.cookies.set(connectionCookie, result.value, cookieOptions(config, result.maxAge));
  return response;
}
