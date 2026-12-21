import { searchTitles } from "@/lib/screen/catalog";
import { isScreenKind, screenGenre } from "@/lib/screen/types";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const genre = screenGenre(params.get("genre"));
  const query = params.get("q")?.trim() ?? "";
  if (!isScreenKind(kind) || !query || query.length > 100 || (params.has("genre") && !genre)) {
    return Response.json({ error: "Invalid search" }, { status: 400 });
  }
  try {
    const titles = await searchTitles(kind, query, genre);
    return Response.json(titles, { headers: { "Cache-Control": "public, s-maxage=900" } });
  } catch {
    return Response.json({ error: "Search unavailable" }, { status: 503 });
  }
}
