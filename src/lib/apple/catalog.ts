import "server-only";
import { z } from "zod";
import { catalogOrigin, developerToken } from "./developer";
import type { AppleTrack } from "./types";

const song = z.object({
  id: z.string(),
  type: z.literal("songs"),
  attributes: z.object({
    name: z.string().min(1),
    artistName: z.string().min(1),
    albumName: z.string().optional(),
    durationInMillis: z.number().positive().optional(),
    isrc: z.string().optional(),
  }),
});

// Resolve just the track the listener selected. Never accept client-supplied
// recording metadata, listening history or a Music User Token on the server.
export async function catalogTrack(storefront: string, id: string): Promise<AppleTrack | null> {
  if (!/^[a-z]{2}$/.test(storefront) || !/^[1-9]\d{0,14}$/.test(id)) return null;
  const response = await fetch(`https://api.music.apple.com/v1/catalog/${storefront}/songs/${id}`, {
    headers: { Authorization: `Bearer ${await developerToken()}`, Origin: catalogOrigin },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(9000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Apple Music catalog unavailable");
  const record = song.safeParse((await response.json())?.data?.[0]);
  if (!record.success || record.data.id !== id) return null;
  const a = record.data.attributes;
  return { id, title: a.name, artist: a.artistName, album: a.albumName, durationMs: a.durationInMillis, isrc: a.isrc };
}
