import { bookPicks } from "@/lib/books/catalog";
import { discoverPage, searchPage } from "@/lib/screen/catalog";
import { isScreenKind, screenGenre } from "@/lib/screen/types";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const genre = screenGenre(params.get("genre"));
  const query = params.get("q")?.trim() ?? "";
  const offset = params.get("offset") ?? "0";
  if (
    !isScreenKind(kind) || (params.has("q") && !query) || query.length > 100 ||
    (params.has("genre") && (!genre || kind === "books")) || !/^(0|[1-9]\d{0,8})$/.test(offset)
  ) {
    return Response.json({ error: "Invalid search" }, { status: 400 });
  }
  try {
    const page = kind === "books"
      ? await bookPicks(query, Number(offset))
      : query
        ? await searchPage(kind, query, genre, Number(offset))
        : await discoverPage(kind, genre, Number(offset));
    const headers = new Headers({ "Cache-Control": "public, s-maxage=900" });
    if (page.nextOffset !== null) headers.set("X-Next-Offset", String(page.nextOffset));
    return Response.json(page.items, { headers });
  } catch {
    return Response.json({ error: "Title catalog unavailable" }, { status: 503 });
  }
}
