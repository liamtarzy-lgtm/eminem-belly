import { getCurrentList } from "@/lib/lists";
import { getSongOptions, getSongRanks } from "@/lib/ranking/catalog";
import { getViewer } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const [viewer, list] = await Promise.all([getViewer(), getCurrentList()]);
  if (!viewer || list.kind !== "artist" || params.get("list") !== list.key) {
    return Response.json({ error: "Your list changed. Refresh the page." }, { status: 409, headers });
  }
  try {
    const [songs, ranks] = await Promise.all([
      params.get("ranksOnly") === "1" ? undefined : getSongOptions(list),
      getSongRanks(viewer.userId, list),
    ]);
    return Response.json({ songs, ranks }, { headers });
  } catch {
    return Response.json({ error: "Unable to load songs" }, { status: 503, headers });
  }
}
