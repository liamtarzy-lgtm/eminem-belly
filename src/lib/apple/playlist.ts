import { z } from "zod";
import { appleRequest, getStorefront } from "./client";
import { normalizeIsrc, recordingScore } from "./match";
import type { PlaylistSong } from "./types";

export function defaultPlaylistSize(total: number, saved = false) {
  if (saved) return total;
  // Suggest a quarter of the ranking, rounded to the nearest five.
  const quarter = Math.round(total / 4 / 5) * 5;
  return Math.min(total, 25, Math.max(10, quarter));
}

export function parsePlaylistSize(value: string, total: number) {
  const count = Number(value);
  return /^\d+$/.test(value) && count >= 1 && count <= total ? count : null;
}

const catalogId = /^[1-9]\d{0,14}$/;
const batchSize = 100;
const isrcBatchSize = 25;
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
    isrc: z.string().nullish(),
    // Apple can return preview-only songs in catalog searches.
    playParams: z.object({ kind: z.literal("song"), id: z.string() }),
  }),
});

type Candidate = PlaylistSong & { id: string; isrc: string | null };

function recordings(items: unknown[]): Candidate[] {
  const valid: Candidate[] = [];
  for (const item of items) {
    const parsed = playable.safeParse(item);
    if (!parsed.success) continue;
    const { id, attributes: a } = parsed.data;
    if (a.playParams.id === id) {
      valid.push({
        id, title: a.name, artist: a.artistName, album: a.albumName,
        durationMs: a.durationInMillis, isrc: normalizeIsrc(a.isrc ?? undefined),
      });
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

// The same recording can have different reported lengths on the two services.
// Only an exact recording code can waive duration. Still check the song credits,
// version and playability in the listener's storefront.
function matchByCode(song: PlaylistSong, code: string, candidates: Candidate[]) {
  return bestMatch({ ...song, durationMs: null }, candidates.filter(track => track.isrc === code));
}

type Playlist = { id: string; url: string };
const created = z.object({
  type: z.literal("library-playlists"),
  id: z.string().regex(/^[\w-][\w.-]*$/),
  attributes: z.object({ isPublic: z.boolean(), url: z.string().nullish() }),
});

export class PartialPlaylistError extends Error {
  readonly id: string;
  readonly url: string;

  constructor(playlist: Playlist, readonly added: number, readonly total: number) {
    super(`Apple Music created the playlist and confirmed ${added} of ${total} songs. Check it in your library before exporting again.`);
    this.id = playlist.id;
    this.url = playlist.url;
  }
}

export class PublicPlaylistError extends Error {}

const music = { appleRequest, getStorefront };
type CatalogApi = typeof music & {
  recordingCodes?: (deezerIds: number[]) => Promise<Record<number, string>>;
};

// The browser contacts Apple directly. Only public Deezer track IDs from
// unresolved songs go back to the server for recording codes.
export async function matchPlaylist(
  input: PlaylistSong[], onProgress: (done: number) => void, signal?: AbortSignal, api: CatalogApi = music,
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
  const unresolved: { index: number; deezerId: number; candidates: Candidate[] }[] = [];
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
      for (const index of indexes) {
        const id = bestMatch(input[index], candidates);
        const { deezerId } = input[index];
        if (!id && deezerId && api.recordingCodes) unresolved.push({ index, deezerId, candidates });
        else finish(index, id);
      }
    }
  }

  // Reuse a search hit when possible. A direct ISRC lookup also finds songs
  // omitted from text search. A missing code must never drop other matches.
  if (!api.recordingCodes) return matched;
  for (let i = 0; i < unresolved.length; i += isrcBatchSize) {
    signal?.throwIfAborted();
    const batch = unresolved.slice(i, i + isrcBatchSize);
    const codes = await api.recordingCodes(batch.map(row => row.deezerId)).catch(() => null);
    signal?.throwIfAborted();
    const retry: { index: number; code: string }[] = [];
    for (const { index, deezerId, candidates } of batch) {
      const code = normalizeIsrc(codes?.[deezerId]);
      const id = code && matchByCode(input[index], code, candidates);
      if (code && !id) retry.push({ index, code });
      else finish(index, id);
    }
    if (!retry.length) continue;
    const unique = new Set(retry.map(row => row.code));
    const response = await api.appleRequest(`${catalog}/songs`, {
      "filter[isrc]": [...unique].join(","),
    }).catch(() => null);
    signal?.throwIfAborted();
    const page = songs.safeParse(response);
    const candidates = page.success ? recordings(page.data.data) : [];
    for (const { index, code } of retry) finish(index, matchByCode(input[index], code, candidates));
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
  // Private playlists usually have no share URL. The listener can open the
  // library entry directly with the ID from the create response.
  const url = attributes.url?.startsWith("https://music.apple.com/")
    ? attributes.url
    : `https://music.apple.com/library/playlist/${encodeURIComponent(id)}`;
  const playlist = { id, url };
  for (let i = batchSize; i < tracks.length; i += batchSize) {
    try {
      await post(`${path}/${id}/tracks`, { data: tracks.slice(i, i + batchSize) });
    } catch {
      throw new PartialPlaylistError(playlist, i, tracks.length);
    }
  }
  return playlist;
}
