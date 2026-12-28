import { lookupTrailer } from "@/lib/screen/trailers";
import { isScreenKind } from "@/lib/screen/types";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const id = params.get("id");
  if (!isScreenKind(kind) || kind === "books" || !id || !/^tt\d{7,10}$/.test(id)) {
    return Response.json({ error: "Invalid title" }, { status: 400 });
  }
  const videoId = await lookupTrailer(kind, id);
  return Response.json(
    { videoId },
    { headers: { "Cache-Control": videoId ? "public, max-age=3600, s-maxage=86400" : "no-store" } },
  );
}
