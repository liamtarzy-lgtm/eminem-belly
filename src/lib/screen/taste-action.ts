"use server";

import { db } from "@/db";
import { getViewer } from "@/lib/session";
import { getOwnScreenRanking } from "./data";
import { isScreenKind, type ScreenKind } from "./types";
import { tasteCard } from "./taste";
import { lookupTasteTags } from "./taste-model";

// Called only from the owner's explicit request. No account, title data,
// ranking order, private book ratings or model options come from the client.
export async function getScreenTaste(kind: ScreenKind) {
  if (!isScreenKind(kind)) return null;
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return null;
  const ranking = await getOwnScreenRanking(viewer.userId, kind);
  if (ranking.length < 5) return null;
  const { tags, note } = await lookupTasteTags(db.$client, kind, ranking);
  const card = tasteCard(kind, ranking, tags);
  return card ? { ...card, note } : null;
}
