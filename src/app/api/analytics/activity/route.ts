import { db } from "@/db";
import { getViewer } from "@/lib/session";
import { activitySchema, recordActivity } from "@/lib/analytics/activity";
import { analyticsEnabled } from "@/lib/analytics/events";

export async function POST(request: Request) {
  if (!analyticsEnabled()) return new Response(null, { status: 404 });
  // A custom header prevents cross-origin forms, including simple text/plain posts.
  if (request.headers.get("X-SongRanker-Activity") !== "1" ||
      request.headers.get("Content-Type") !== "application/json" ||
      (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) {
    return new Response(null, { status: 403 });
  }
  const input = activitySchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const viewer = await getViewer();
  if (!viewer || (viewer.isGuest && input.data.action !== "rank")) return new Response(null, { status: 401 });
  try {
    const result = await recordActivity(db.$client, viewer.userId, input.data);
    if (result === null) return new Response(null, { status: 204 });
    return Response.json(result === "revisited" ? { revisited: true } : { day: result },
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
