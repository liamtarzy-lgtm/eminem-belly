"use client";

import {
  activityFor, analyticsEnabled, events, pagePath, safeFields,
  type EventFields, type EventName, type Kind,
} from "./analytics/events";

type Hit = [EventName, string, Record<string, string | number>];
declare global {
  interface Window {
    songRankerHits?: { push: (hit: Hit) => void; length?: number };
  }
}

// Once per document and UTC day, then deduplicated across devices in SQL.
// The server reads the authenticated viewer or guest cookie itself.
const sent = new Set<string>();
function recordDay(
  action: ReturnType<typeof activityFor> | "reply", kind?: Kind,
  reply?: { id: number; source: EventFields["source"] },
) {
  if (!action || !analyticsEnabled()) return;
  const key = [Math.floor(Date.now() / 86400000), action, kind, reply?.id].join("/");
  if (sent.has(key)) return;
  sent.add(key);
  void fetch("/api/analytics/activity", {
    method: "POST", credentials: "same-origin", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json", "X-SongRanker-Activity": "1" },
    body: JSON.stringify({ action, kind, replyId: reply?.id }), keepalive: true,
  }).then(async response => {
    if (!response.ok) { sent.delete(key); return; }
    const { day, revisited } = response.status === 200 ? await response.json() : {};
    if (reply) track(revisited ? "matchup_reply_revisited" : "matchup_reply_viewed", { kind, source: reply.source });
    if (day === 0) track("activity_started", { kind });
    if (day === 1) track("return_day_1", { kind });
    if (day === 7) track("return_day_7", { kind });
    if (day === 30) track("return_day_30", { kind });
  }).catch(() => sent.delete(key));
}

// The internal answer ID is used only by SongRanker to deduplicate views.
export function trackUnreadReply(kind: Kind, source: EventFields["source"], id: number) {
  recordDay("reply", kind, { id, source });
}

export function track(name: EventName, fields: EventFields = {}) {
  if (typeof window === "undefined" || !analyticsEnabled() || !events.includes(name)) return;
  try {
    const params = safeFields(fields);
    const hits = window.songRankerHits ??= [] as Hit[];
    if ((hits.length ?? 0) < 100) hits.push([name, pagePath(location.pathname), params]);
    recordDay(activityFor(name), params.kind as Kind | undefined);
    if (name === "ranking_choice" && params.kind) {
      const key = "sr:first_choice:" + params.kind;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        track("ranking_first_choice", fields);
      }
    }
  } catch {
    // Storage, privacy extensions or a blocked tag must never interrupt a pick.
  }
}

export function trackPlacement(
  kind: Kind, total: number, localListKey: string, source: EventFields["source"] = "rank",
  previous = kind === "songs" && total === 2 ? 0 : total - 1,
) {
  if (typeof window === "undefined" || !analyticsEnabled() || !Number.isSafeInteger(total) || total < 1) return;
  track("ranking_placed", { kind, source });
  // Initial pairs and imports may cross multiple thresholds at once.
  for (const milestone of [1, 5, 10, 25, 50] as const) {
    if (milestone <= previous || milestone > total) continue;
    try {
      const key = "sr:milestone:" + kind + ":" + localListKey + ":" + milestone;
      if (sessionStorage.getItem(key)) continue;
      sessionStorage.setItem(key, "1");
    } catch { /* Some in-app browsers have storage disabled. */ }
    track("ranking_milestone", { kind, source, milestone });
  }
}
