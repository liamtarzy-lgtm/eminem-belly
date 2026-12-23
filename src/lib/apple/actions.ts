"use server";

import { getViewer } from "@/lib/session";
import { appleMusicEnabled } from "./developer";
import { catalogTrack } from "./catalog";
import { lookupRecordingCodes } from "./recording-codes";
import { resolveAppleTrack } from "./resolve";

export async function isMusicViewer(accountId: string) {
  if (!appleMusicEnabled()) return false;
  const viewer = await getViewer();
  return !!viewer && !viewer.isGuest && viewer.userId === accountId;
}

export async function playlistRecordingCodes(accountId: string, deezerIds: number[]): Promise<Record<number, string>> {
  if (!await isMusicViewer(accountId)) return {};
  return lookupRecordingCodes(deezerIds);
}

export async function pickAppleTrack(accountId: string, storefront: string, id: string) {
  if (!await isMusicViewer(accountId)) return { error: "Your account changed. Refresh to continue." } as const;
  if (typeof storefront !== "string" || typeof id !== "string") return { error: "Invalid track." } as const;
  try {
    const track = await catalogTrack(storefront, id);
    const song = track && await resolveAppleTrack(track);
    return song ? { song } : { error: "We couldn’t verify this recording. Try searching for it by title." };
  } catch {
    return { error: "Couldn’t look up this recording. Try again." };
  }
}
