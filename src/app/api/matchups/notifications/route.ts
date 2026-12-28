import { getUnreadMatchups } from "@/lib/matchups/data";
import { getViewer } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const viewer = await getViewer();
  // A tab left open during an account switch should never show the new
  // account's responses under the old profile.
  const expected = request.headers.get("X-SongRanker-Account");
  if (!viewer || viewer.isGuest || (expected && viewer.userId !== expected)) {
    return Response.json(null, { status: 401, headers });
  }
  return Response.json(await getUnreadMatchups(viewer.userId), { headers });
}
