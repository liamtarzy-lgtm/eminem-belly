"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/session";
import type { PlaylistSong } from "@/lib/apple/types";
import { createPlaylist, listPlaylists, matchTracks, playlistTracks, SpotifyError } from "./api";
import {
  authorize, connectionCookie, cookieOptions, pendingCookie, pendingSeconds,
  readConnection, sourceSchema, spotifyConfig, spotifyPath,
} from "./connection";

async function signedIn(accountId: string) {
  const viewer = await getViewer();
  return viewer && !viewer.isGuest && viewer.userId === accountId;
}

export async function connectSpotify(accountId: string, source: string) {
  const config = await signedIn(accountId) && spotifyConfig(accountId);
  if (!config || !sourceSchema.safeParse(source).success) redirect("/spotify");
  if ((await headers()).get("origin") !== config.origin) redirect("/spotify?issue=origin");
  const { cookie, url } = await authorize(config, accountId, source);
  (await cookies()).set(pendingCookie, cookie, cookieOptions(config, pendingSeconds));
  redirect(url);
}

export async function disconnectSpotify(accountId: string, source: string) {
  const jar = await cookies();
  if (await signedIn(accountId)) {
    jar.delete(connectionCookie);
    jar.delete(pendingCookie);
  }
  redirect(sourceSchema.safeParse(source).success ? spotifyPath(source) : "/spotify");
}

// A previously reviewed list must never be written through a new connection
// established by another tab, even for the same SongRanker account.
async function withSpotify<T>(
  accountId: string, connectionId: string, read: boolean, run: (token: string) => Promise<T>,
): Promise<T | { error: string }> {
  if (!await signedIn(accountId)) return { error: "Your account changed. Refresh to continue." };
  const connection = await readConnection(accountId, (await cookies()).get(connectionCookie)?.value);
  if (!connection || connection.connectionId !== connectionId || (read && !connection.read)) {
    return { error: "Your Spotify connection changed or expired. Refresh to reconnect." };
  }
  try {
    return await run(connection.token);
  } catch (error) {
    return { error: error instanceof SpotifyError ? error.message : "Spotify is unavailable. Try again later." };
  }
}

export async function spotifyPlaylists(accountId: string, connectionId: string, offset: number) {
  return withSpotify(accountId, connectionId, true, token => listPlaylists(token, offset));
}

export async function spotifyTracks(accountId: string, connectionId: string, playlistId: string, offset: number) {
  return withSpotify(accountId, connectionId, true, token => playlistTracks(token, playlistId, offset));
}

const batch = z.array(z.object({
  title: z.string().max(1000), artist: z.string().max(1000), album: z.string().max(1000).nullish(),
  durationMs: z.number().nonnegative().nullish(),
})).min(1).max(10);

export async function spotifyMatch(accountId: string, connectionId: string, songs: PlaylistSong[]) {
  const parsed = batch.safeParse(songs);
  if (!parsed.success) return { error: "Check your selected songs and try again." };
  return withSpotify(accountId, connectionId, false, token => matchTracks(token, parsed.data));
}

export async function spotifyCreate(accountId: string, connectionId: string, name: string, ids: string[]) {
  if (typeof name !== "string" || !name.trim() || name.length > 100) return { error: "Check your playlist name." };
  return withSpotify(accountId, connectionId, false, token => createPlaylist(token, name, ids));
}
