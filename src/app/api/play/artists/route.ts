import { lookupArtists } from "@/lib/deezer";

export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get("q")?.trim();
  if (!term || term.length > 100) {
    return Response.json({ error: "Enter an artist name." }, { status: 400 });
  }
  try {
    const results = await lookupArtists(term);
    const artists = results.filter(({ id, name }) => Number.isSafeInteger(id) && id > 0 && name?.trim())
      .map(({ id, name, fans }) => ({ id, name, fans }));
    return Response.json({ artists }, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=3600" },
    });
  } catch {
    return Response.json({ error: "Artist search is temporarily unavailable." }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
