import { NextResponse } from "next/server";
import { openMusicPath } from "@/lib/friends/links";
import { getSharedMusicList, LIST_COOKIE, listCookieOptions } from "@/lib/lists";
import { getViewer } from "@/lib/session";
import { slugify } from "@/lib/site";

// Select the artist only on the way to the viewer's own page. Reading a
// shared ranking must never change the current artist or start a session.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const keys = params.getAll("list");
  const [viewer, list] = await Promise.all([
    getViewer(),
    getSharedMusicList(keys.length === 1 ? keys[0] : null),
  ]);
  const view = params.get("view");
  const browse = view === "browse" && list.kind === "artist" && keys[0] === list.key;
  const rank = view === "rank" || browse;
  const tiers = view === "tiers";
  let destination = browse ? `/#browse-${list.key}` : rank ? "/" : tiers ? "/list?view=tiers" : "/list";
  if (!viewer) {
    const next = openMusicPath(list.key, tiers ? "tiers" : "list");
    destination = rank
      ? list.kind === "artist" ? `/rank/${slugify(list.label)}` : "/"
      : `/sign-in?from=${encodeURIComponent(next)}`;
  }
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: destination, "Cache-Control": "private, no-store" },
  });
  if (viewer && request.method === "GET" && !request.headers.has("next-router-prefetch")) {
    response.cookies.set(LIST_COOKIE, list.key, listCookieOptions);
  }
  return response;
}
