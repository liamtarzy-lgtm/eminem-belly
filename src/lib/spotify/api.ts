import "server-only";
import { z } from "zod";
import { recordingScore } from "@/lib/apple/match";
import type { PlaylistSong } from "@/lib/apple/types";

export type SpotifyTrack = { id: string; title: string; artist: string; explicit: boolean };

const messages: Record<number, string> = {
  400: "Check your Spotify selection and try again.",
  401: "Reconnect Spotify to continue.",
  403: "Spotify hasn’t allowed access. Check your account and permissions.",
  404: "Spotify couldn’t open this playlist. Try a playlist created by a listener.",
  409: "A Spotify playlist is already being created. Check your library before trying again.",
  429: "Spotify is busy. Please try again later.",
};

export class SpotifyError extends Error {
  constructor(readonly status: number, message = messages[status] ?? "Spotify couldn’t complete the request. Please try again.") {
    super(message);
  }
}

const id = z.string().regex(/^[a-zA-Z0-9]{22}$/);
const name = z.string().trim().min(1);
const playlistInfo = z.object({ id, name });
const trackInfo = z.object({
  type: z.literal("track"), id, name, explicit: z.boolean(),
  artists: z.array(z.object({ name })).min(1),
  is_local: z.literal(false).optional(),
  is_playable: z.literal(true).optional(),
  restrictions: z.null().optional(),
  album: z.object({ name: z.string() }).optional(),
  duration_ms: z.number().positive().optional(),
});
const entry = z.object({ is_local: z.literal(false).optional(), item: trackInfo });
const search = z.object({ tracks: z.object({ items: z.array(z.unknown()).max(10) }) });
const created = z.object({ id, public: z.boolean() });
const addedItems = z.object({ snapshot_id: name });
const selectedTracks = z.array(id).min(1).max(10_000);

function metadata(track: z.infer<typeof trackInfo>): SpotifyTrack {
  return {
    id: track.id, title: track.name, artist: track.artists.map(a => a.name).join(", "),
    explicit: track.explicit,
  };
}

async function request(token: string, path: string, body?: object, deadline?: AbortSignal): Promise<unknown> {
  if (!token.trim()) throw new SpotifyError(401);
  const timeout = AbortSignal.timeout(8_000);
  try {
    const response = await fetch(`https://api.spotify.com/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: deadline ? AbortSignal.any([deadline, timeout]) : timeout,
      cache: "no-store", redirect: "error",
    });
    if (!response.ok) throw new SpotifyError(response.status);
    return await response.json();
  } catch (error) {
    if (error instanceof SpotifyError) throw error;
    throw new SpotifyError(502);
  }
}

async function page(token: string, path: string, offset: number, limit: number) {
  if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new SpotifyError(400);
  const data = await request(token, `${path}?offset=${offset}&limit=${limit}`);
  const result = z.object({ items: z.array(z.unknown()).max(limit), next: z.string().nullable() }).safeParse(data);
  if (!result.success) throw new SpotifyError(502);
  const { items, next } = result.data;
  // Never follow a remote URL with the listener's credentials. Count all
  // entries, even those we skip, when constructing the next request.
  const cursor = offset + items.length;
  return { items, next: next && items.length && cursor <= 100_000 ? cursor : null };
}

export async function listPlaylists(token: string, offset: number) {
  const result = await page(token, "me/playlists", offset, 50);
  const items = result.items.flatMap(value => {
    const parsed = playlistInfo.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  return { items, next: result.next };
}

export async function playlistTracks(token: string, playlist: string, offset: number) {
  if (!id.safeParse(playlist).success) throw new SpotifyError(400);
  const result = await page(token, `playlists/${playlist}/items`, offset, 100);
  const items = result.items.flatMap(value => {
    const parsed = entry.safeParse(value);
    return parsed.success ? [metadata(parsed.data.item)] : [];
  });
  return { items, skipped: result.items.length - items.length, next: result.next };
}

function bestMatch(song: PlaylistSong, candidates: unknown[]) {
  let best: SpotifyTrack | null = null;
  let score = -1;
  for (const value of candidates) {
    const parsed = trackInfo.safeParse(value);
    if (!parsed.success) continue;
    const track = metadata(parsed.data);
    const match = recordingScore(song, {
      ...track, durationMs: parsed.data.duration_ms, album: parsed.data.album?.name,
    });
    if (match !== null && match > score) {
      best = track;
      score = match;
    }
  }
  return best;
}

export async function matchTracks(token: string, songs: PlaylistSong[]): Promise<(SpotifyTrack | null)[]> {
  if (songs.length > 10) throw new SpotifyError(400);
  const matches = Array<SpotifyTrack | null>(songs.length).fill(null);
  const queries = new Map<string, number[]>();
  for (const [index, song] of songs.entries()) {
    const title = song.title.trim(), artist = song.artist.trim();
    if (!title || !artist) continue;
    const term = `${title} ${artist}`.slice(0, 250);
    queries.set(term, [...(queries.get(term) ?? []), index]);
  }
  const requests = [...queries];
  const deadline = AbortSignal.timeout(25_000);
  for (let i = 0; i < requests.length; i += 3) {
    await Promise.all(requests.slice(i, i + 3).map(async ([q, indexes]) => {
      const params = new URLSearchParams({ type: "track", q, limit: "10" });
      const result = search.safeParse(await request(token, `search?${params}`, undefined, deadline));
      if (!result.success) throw new SpotifyError(502);
      for (const index of indexes) matches[index] = bestMatch(songs[index], result.data.tracks.items);
    }));
  }
  return matches;
}

// Back up the UI's submit guard for overlapping requests on this instance.
// Spotify has no idempotency key. Never retry an ambiguous write.
const writing = new Set<string>();
export async function createPlaylist(token: string, name: string, ids: string[]) {
  const title = name.trim();
  const selected = selectedTracks.safeParse(ids);
  if (!title || title.length > 100 || !selected.success) throw new SpotifyError(400);
  if (writing.has(token)) throw new SpotifyError(409);
  writing.add(token);
  const deadline = AbortSignal.timeout(25_000);
  try {
    const response = await request(token, "me/playlists", { name: title, public: false }, deadline)
      .catch(error => {
        if (error instanceof SpotifyError && error.status < 500) throw error;
        return null;
      });
    const playlist = created.safeParse(response);
    if (!playlist.success) {
      throw new SpotifyError(502, "Couldn’t confirm playlist creation. Check Spotify before trying again.");
    }
    if (playlist.data.public) {
      throw new SpotifyError(502, "Spotify reported a public playlist. No songs were added. Check its privacy in Spotify.");
    }
    const url = `https://open.spotify.com/playlist/${playlist.data.id}`;
    let added = 0;
    while (added < selected.data.length) {
      const uris = selected.data.slice(added, added + 100).map(id => `spotify:track:${id}`);
      const result = await request(token, `playlists/${playlist.data.id}/items`, { uris }, deadline).catch(() => null);
      if (!addedItems.safeParse(result).success) return { url, added, complete: false };
      added += uris.length;
    }
    return { url, added, complete: true };
  } finally {
    writing.delete(token);
  }
}
