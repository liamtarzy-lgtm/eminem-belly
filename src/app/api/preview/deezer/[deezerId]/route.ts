import { NextResponse } from "next/server";

// 30s preview for a Deezer track that isn't saved yet (search results).
// Deezer preview URLs are signed and expire, so fetch a fresh one each play.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ deezerId: string }> },
) {
  const id = Number((await params).deezerId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "bad id" }, { status: 400 });
  }
  try {
    const res = await fetch(`https://api.deezer.com/track/${id}`, { cache: "no-store" });
    if (res.ok) {
      const track = (await res.json()) as { preview?: string };
      if (track.preview) return NextResponse.redirect(track.preview, 302);
    }
  } catch {
    // fall through
  }
  return NextResponse.json({ error: "no preview available" }, { status: 404 });
}
