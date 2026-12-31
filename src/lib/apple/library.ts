"use client";

import {
  appleRequest, artworkUrl, getReplay, getReplayItems, ReplayUnavailableError, type AppleResource,
} from "./client";
import type { AppleTrack } from "./types";

export type ReplayArtist = { id: string | null; name: string; artwork?: string };
export type LibraryPlaylist = { id: string; name: string; artwork?: string };
export type PlaylistTrack = AppleTrack & { localOnly?: true };

const playlistsPath = "/v1/me/library/playlists";
const isLibraryId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9][\w.-]{0,255}$/.test(id);
const isCatalogId = (id: unknown): id is string => typeof id === "string" && /^[1-9]\d{0,14}$/.test(id);
const text = (value: unknown) => typeof value === "string" ? value.trim() || undefined : undefined;

export async function getTopArtists(): Promise<{
  year: string; source: "top-artists" | "top-songs"; artists: ReplayArtist[];
}> {
  try {
    const { year, items } = await getReplayItems("artist");
    const artists = new Map<string, ReplayArtist>();
    for (const { id, attributes } of items) {
      const name = text(attributes?.name);
      if (!name || !isCatalogId(id) || artists.has(id)) continue;
      artists.set(id, { id, name, artwork: artworkUrl(attributes?.artwork?.url) });
    }
    if (artists.size) return { year, source: "top-artists", artists: [...artists.values()] };
  } catch (error) {
    if (!(error instanceof ReplayUnavailableError)) throw error;
  }

  // Some listeners have top songs but no artist view. Count distinct Replay
  // songs per credit, keeping Replay order to break ties. These aren't plays.
  try {
    const { year, songs } = await getReplay();
    const groups = new Map<string, { name: string; count: number }>();
    for (const song of songs) {
      const name = song.artist.trim().replace(/\s+/g, " ");
      const key = name.toLowerCase();
      const group = groups.get(key);
      if (group) group.count++;
      else groups.set(key, { name, count: 1 });
    }
    const artists = [...groups.values()].sort((a, b) => b.count - a.count).map(({ name }) => ({ id: null, name }));
    return { year, source: "top-songs", artists };
  } catch (error) {
    if (!(error instanceof ReplayUnavailableError)) throw error;
    return { year: "", source: "top-artists", artists: [] };
  }
}

// Treat next as opaque to the UI. Take only a forward offset for this exact
// resource from Apple's pagination URL and reconstruct the request ourselves.
function offsetFor(path: string, next: string) {
  if (typeof next !== "string" || !next.startsWith(path + "?")) return;
  const offset = new URLSearchParams(next.slice(path.length + 1)).get("offset");
  return offset && /^[1-9]\d{0,9}$/.test(offset) ? offset : undefined;
}

async function libraryPage(path: string, cursor?: string) {
  const params: Record<string, string> = { limit: "100" };
  if (cursor !== undefined) {
    const offset = offsetFor(path, cursor);
    if (!offset) throw new Error("Invalid Apple Music page.");
    params.offset = offset;
  }
  const page = await appleRequest(path, params) as { data?: AppleResource[]; next?: string };
  if (!Array.isArray(page?.data)) throw new Error("Apple Music couldn’t load your library.");
  const offset = page.next && offsetFor(path, page.next);
  const next = offset && Number(offset) > Number(params.offset ?? 0) ? path + "?offset=" + offset : undefined;
  return { data: page.data, next };
}

export async function getLibraryPlaylists(next?: string): Promise<{ playlists: LibraryPlaylist[]; next?: string }> {
  const page = await libraryPage(playlistsPath, next);
  const playlists: LibraryPlaylist[] = [];
  for (const entry of page.data) {
    const name = text(entry?.attributes?.name);
    if (!name || entry.type !== "library-playlists" || !isLibraryId(entry.id)) continue;
    playlists.push({ id: entry.id, name, artwork: artworkUrl(entry.attributes?.artwork?.url) });
  }
  return { playlists, next: page.next };
}

function playlistTrack(entry: AppleResource): PlaylistTrack | undefined {
  if (entry?.type !== "library-songs" && entry?.type !== "songs") return;
  const attrs = entry.attributes;
  const catalog = entry.type === "songs" ? entry : entry.relationships?.catalog?.data?.[0];
  const catalogId = [catalog?.id, attrs?.playParams?.catalogId].find(isCatalogId);
  const details = catalog?.attributes;
  const title = text(attrs?.name) ?? text(details?.name);
  const artist = text(attrs?.artistName) ?? text(details?.artistName);
  if (!title || !artist) return;
  // Uploaded songs may only have a library ID. Keep them rankable locally
  // without ever passing a private library ID off as a catalog identifier.
  if (!catalogId && (entry.type !== "library-songs" || !isLibraryId(entry.id))) return;
  const duration = attrs?.durationInMillis ?? details?.durationInMillis;
  return {
    ...(catalogId ? { id: catalogId } : { id: "library:" + entry.id, localOnly: true }),
    title, artist,
    album: text(attrs?.albumName) ?? text(details?.albumName),
    durationMs: typeof duration === "number" && Number.isFinite(duration) && duration > 0 ? duration : undefined,
    isrc: text(details?.isrc) ?? text(attrs?.isrc),
    artwork: artworkUrl(attrs?.artwork?.url) ?? artworkUrl(details?.artwork?.url),
  };
}

export async function getPlaylistTracks(playlistId: string, next?: string): Promise<{
  songs: PlaylistTrack[]; unavailable: number; next?: string;
}> {
  if (!isLibraryId(playlistId)) throw new Error("Invalid Apple Music playlist.");
  const page = await libraryPage(`${playlistsPath}/${playlistId}/tracks`, next);
  const songs = page.data.map(playlistTrack).filter(song => song !== undefined);
  return { songs, unavailable: page.data.length - songs.length, next: page.next };
}
