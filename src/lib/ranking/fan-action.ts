"use server";

import { db } from "@/db";
import { getCurrentList } from "@/lib/lists";
import { getViewer } from "@/lib/session";
import { getRanking, withDisplayRanks } from "./queries";
import { fanTarget, fanType } from "./fan-type";
import { artistPresentation } from "./music-card";
import { hasEditorialStyles } from "./fan-styles";
import { requestCatalog, sampleFor } from "./fan-service";
import { FanAnalysisError } from "./fan-model";

// Invoked only when opening More. The browser supplies no song data and
// cannot trigger an arbitrary artist lookup by changing the ID.
export async function deepenFanType(artistId: number) {
  try {
    if (!Number.isSafeInteger(artistId) || artistId <= 0 || hasEditorialStyles(artistId)) return null;
    const viewer = await getViewer();
    if (!viewer || viewer.isGuest) return null;
    const list = await getCurrentList();
    if (list.kind !== "artist" || list.artist.deezerArtistId !== artistId) return null;
    const ranked = withDisplayRanks(await getRanking(viewer.userId, list.key));
    if (ranked.length < 4) return null;
    const sample = await sampleFor(artistId);
    if (ranked.length < fanTarget(sample.length)) return null;
    const catalog = await requestCatalog(db.$client, list.artist, sample);
    if (!catalog) return { unavailable: "deferred" };
    const result = fanType(list.artist, ranked, sample, catalog);
    return result && artistPresentation(ranked, list.artist, result);
  } catch (error) {
    return { unavailable: error instanceof FanAnalysisError ? error.code : "storage" };
  }
}
