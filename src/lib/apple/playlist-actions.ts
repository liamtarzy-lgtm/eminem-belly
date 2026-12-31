"use server";

import { db } from "@/db";
import { getViewer } from "@/lib/session";
import { appleMusicEnabled } from "./developer";
import type { PlaylistProgress } from "./playlist-ranking";
import { playlistStore, type PlaylistProgressResult } from "./playlist-store";

export type { PlaylistProgressResult } from "./playlist-store";

export async function loadPlaylistProgress(accountId: string, playlistId: string): Promise<PlaylistProgressResult> {
  if (!appleMusicEnabled()) return { kind: "unavailable" };
  return playlistStore(db.$client, await getViewer(), accountId, playlistId);
}

export async function savePlaylistProgress(
  accountId: string, playlistId: string, version: number, progress: PlaylistProgress,
): Promise<PlaylistProgressResult> {
  if (!appleMusicEnabled()) return { kind: "unavailable" };
  return playlistStore(db.$client, await getViewer(), accountId, playlistId, { version, progress });
}
