import { z } from "zod";
import { appleRequest, getStorefront } from "./client";
import { recordingScore } from "./match";
import type { PlaylistSong } from "./types";

const catalogId = /^[1-9]\d{0,14}$/;
const batchSize = 100;
const songs = z.object({ data: z.array(z.unknown()) });
const search = z.object({ results: z.object({ songs: songs.optional() }) });
const playable = z.object({
  id: z.string().regex(catalogId),
  type: z.literal("songs"),
  attributes: z.object({
    name: z.string(),
    artistName: z.string(),
    albumName: z.string().optional(),
    durationInMillis: z.number().positive().optional(),
    // Apple can return preview-only songs in catalog searches.
    playParams: z.object({ kind: z.literal("song"), id: z.string() }),
  }),
});

type Candidate = PlaylistSong & { id: string };

function recordings(items: unknown[]): Candidate[] {
  const valid: Candidate[] = [];
  for (const item of items) {
    const parsed = playable.safeParse(item);
    if (!parsed.success) continue;
    const { id, attributes: a } = parsed.data;
    if (a.playParams.id === id) {
      valid.push({ id, title: a.name, artist: a.artistName, album: a.albumName, durationMs: a.durationInMillis });
    }
  }
  return valid;
}

function bestMatch(song: PlaylistSong, candidates: Candidate[]) {
  let best: string | null = null;
  let score = -1;
  for (const candidate of candidates) {
    const value = recordingScore(song, candidate);
    if (value !== null && value > score) {
      score = value;
      best = candidate.id;
    }
  }
  return best;
}

type Playlist = { id: string; url?: string };
const created = z.object({
  type: z.literal("library-playlists"),
  id: z.string().regex(/^[\w-][\w.-]*$/),
  attributes: z.object({ isPublic: z.boolean(), url: z.string().optional() }),
});

export class PartialPlaylistError extends Error {
  readonly id: string;
  readonly url?: string;

  constructor(playlist: Playlist, readonly added: number, readonly total: number) {
    super(`Apple Music created the playlist and confirmed ${added} of ${total} songs. Check it in your library before exporting again.`);
    this.id = playlist.id;
    this.url = playlist.url;
  }
}

export class PublicPlaylistError extends Error {}

const music = { appleRequest, getStorefront };

// Keep the catalog review read-only. The browser contacts Apple directly
// and only sends titles and artists for songs with no verified catalog ID.
export async function matchPlaylist(
  input: PlaylistSong[], onProgress: (done: number) => void, signal?: AbortSignal, api = music,
): Promise<(string | null)[]> {
  signal?.throwIfAborted();
  if (!input.length) return [];
  const storefront = await api.getStorefront();
  if (!/^[a-z]{2}$/.test(storefront)) throw new Error("Apple Music storefront unavailable.");
  const catalog = `/v1/catalog/${storefront}`;
  const matched = Array<string | null>(input.length).fill(null);
  let done = 0;
  function finish(index: number, id: string | null) {
    signal?.throwIfAborted();
    matched[index] = id;
    onProgress(++done);
  }

  // Apple can omit unavailable IDs and reorder the response.
  const ids = [...new Set(input.map(song => String(song.appleId)).filter(id => catalogId.test(id)))];
  const byId = new Map<string, Candidate>();
  for (let i = 0; i < ids.length; i += batchSize) {
    signal?.throwIfAborted();
    const batch = ids.slice(i, i + batchSize);
    const response = await api.appleRequest(`${catalog}/songs`, { ids: batch.join(",") });
    signal?.throwIfAborted();
    const page = songs.safeParse(response);
    if (!page.success) throw new Error("Couldn’t verify the songs in Apple Music.");
    for (const track of recordings(page.data.data)) {
      if (batch.includes(track.id)) byId.set(track.id, track);
    }
  }

  const missing = new Map<string, number[]>();
  for (const [index, song] of input.entries()) {
    const known = byId.get(String(song.appleId));
    if (!song.title.trim() || !song.artist.trim()) finish(index, null);
    else if (known && recordingScore(song, known) !== null) finish(index, known.id);
    else {
      const term = `${song.title.trim()} ${song.artist.trim()}`;
      const group = missing.get(term) ?? [];
      group.push(index);
      missing.set(term, group);
    }
  }

  // Search once per query, in small waves. A failed wave stops the export
  // review without starting any additional calls or writing a playlist.
  const queries = [...missing];
  for (let i = 0; i < queries.length; i += 3) {
    signal?.throwIfAborted();
    const results = await Promise.all(queries.slice(i, i + 3).map(async ([term, indexes]) => {
      signal?.throwIfAborted();
      const response = await api.appleRequest(`${catalog}/search`, { term, types: "songs", limit: "10" });
      const page = search.safeParse(response);
      if (!page.success) throw new Error("Couldn’t verify these Apple Music search results.");
      return { indexes, candidates: recordings(page.data.results.songs?.data ?? []) };
    }));
    for (const { indexes, candidates } of results) {
      for (const index of indexes) finish(index, bestMatch(input[index], candidates));
    }
  }
  return matched;
}

// Only call on explicit confirmation of the reviewed songs. Never retry
// a write automatically, since a dropped response can still mean success.
export async function createPrivatePlaylist(name: string, ids: string[], api = music): Promise<Playlist> {
  if (!name.trim()) throw new Error("Enter a playlist name.");
  if (!ids.length || ids.some(id => typeof id !== "string" || !catalogId.test(id))) {
    throw new Error("Choose available songs first.");
  }
  const path = "/v1/me/library/playlists";
  const tracks = ids.map(id => ({ id, type: "songs" }));
  const post = (endpoint: string, data: unknown) =>
    api.appleRequest(endpoint, undefined, { method: "POST", body: JSON.stringify(data) });
  const response = await post(path, {
    attributes: { name: name.trim(), isPublic: false },
    relationships: { tracks: { data: tracks.slice(0, batchSize) } },
  }).catch(() => null);
  const result = z.object({ data: z.tuple([created]) }).safeParse(response);
  if (!result.success) {
    throw new Error("Couldn’t confirm playlist creation. Check Apple Music before trying again.");
  }
  const { id, attributes } = result.data.data[0];
  if (attributes.isPublic) throw new PublicPlaylistError("Apple Music reported a public playlist. Check its privacy in your library.");
  const playlist: Playlist = { id };
  if (attributes.url?.startsWith("https://music.apple.com/")) playlist.url = attributes.url;
  for (let i = batchSize; i < tracks.length; i += batchSize) {
    try {
      await post(`${path}/${id}/tracks`, { data: tracks.slice(i, i + batchSize) });
    } catch {
      throw new PartialPlaylistError(playlist, i, tracks.length);
    }
  }
  return playlist;
}
