import { isBookId } from "@/lib/books/identity";
import { getFriendRanks } from "@/lib/friends/affinity";
import { baseScreenId, isScreenId } from "@/lib/screen/seasons";
import { isScreenKind } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const ids = params.getAll("id");
  if (
    !isScreenKind(kind) ||
    ids.length < 1 ||
    ids.length > 2 ||
    ids.some((id) => kind === "books"
      ? !isBookId(id)
      : !isScreenId(id) || (kind === "movies" && baseScreenId(id) !== id))
  ) {
    return Response.json({ error: "Invalid matchup" }, { status: 400, headers });
  }
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return Response.json({}, { headers });
  return Response.json(await getFriendRanks(viewer.userId, kind, ids), { headers });
}
