"use client";

import type { AppleTrack } from "./types";

type Post = { method: "POST"; body: string };
type Music = {
  isAuthorized: boolean;
  storefrontId?: string;
  authorize(): Promise<unknown>;
  unauthorize(): Promise<unknown>;
  api: {
    music(
      path: string,
      params: Record<string, string>,
      options?: { fetchOptions: Post & { headers: Record<string, string> } },
    ): Promise<{ data?: unknown }>;
  };
};
type MusicKit = {
  configure(options: {
    developerToken: string;
    app: { name: string; build: string };
  }): Promise<Music>;
};

const OWNER = "songranker.appleMusic.account";
const RECONNECT = "Reconnect Apple Music to continue.";
const LOAD_ERROR = "Apple Music couldn’t load. Please try again.";
let configured: { music: Music; expires: number } | undefined;
let session: { accountId: string; music: Music } | undefined;
let preparing: { accountId: string; promise: Promise<boolean> } | undefined;

function loadMusicKit(): Promise<MusicKit> {
  const browser = window as Window & { MusicKit?: MusicKit };
  if (browser.MusicKit) return Promise.resolve(browser.MusicKit);
  return new Promise<MusicKit>((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = setTimeout(fail, 15000);
    function cleanUp() {
      clearTimeout(timeout);
      document.removeEventListener("musickitloaded", ready);
      script.onload = script.onerror = null;
    }
    function ready() {
      if (!browser.MusicKit) return;
      cleanUp();
      resolve(browser.MusicKit);
    }
    function fail() {
      cleanUp();
      script.remove();
      reject(new Error(LOAD_ERROR));
    }
    script.src = "https://js-cdn.music.apple.com/musickit/v3/musickit.js";
    script.async = true;
    document.addEventListener("musickitloaded", ready);
    script.onload = ready;
    script.onerror = fail;
    document.head.appendChild(script);
  });
}

// Only MusicKit holds Apple credentials. The marker keeps its origin-wide
// authorization from automatically following a change of SongRanker user.
async function prepare(accountId: string) {
  const response = await fetch("/api/apple-music/token", {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(LOAD_ERROR);
  const { token, accountId: viewer } = await response.json();
  if (!accountId || viewer !== accountId || typeof token !== "string" || !token) {
    throw new Error(LOAD_ERROR);
  }
  if (!configured || Date.now() >= configured.expires) {
    const sdk = await loadMusicKit();
    const music = await sdk.configure({
      developerToken: token,
      app: { name: "SongRanker", build: "1.0.0" },
    });
    // The server issues one-hour developer tokens. Refresh before expiry.
    configured = { music, expires: Date.now() + 55 * 60_000 };
  }
  const { music } = configured;
  if (music.isAuthorized && window.localStorage.getItem(OWNER) !== accountId) {
    window.localStorage.removeItem(OWNER);
    await music.unauthorize();
    if (music.isAuthorized) throw new Error(LOAD_ERROR);
  }
  return { accountId, music };
}

export async function prepareAppleMusic(accountId: string): Promise<boolean> {
  if (preparing?.accountId === accountId) return preparing.promise;
  session = undefined;
  // The SDK is a singleton. Serialize configuration across account changes,
  // and only let the latest caller publish a ready session.
  const previous = preparing?.promise;
  const promise = Promise.resolve(previous)
    .catch(() => undefined)
    .then(() => prepare(accountId))
    .then((ready) => {
      if (preparing?.promise !== promise) throw new Error(LOAD_ERROR);
      session = ready;
      return ready.music.isAuthorized;
    })
    .catch(() => { throw new Error(LOAD_ERROR); })
    .finally(() => {
      if (preparing?.promise === promise) preparing = undefined;
    });
  preparing = { accountId, promise };
  return promise;
}

export async function connectAppleMusic(): Promise<void> {
  const current = session;
  if (!current) throw new Error(LOAD_ERROR);
  const { music, accountId } = current;
  if (music.isAuthorized) {
    if (window.localStorage.getItem(OWNER) !== accountId) throw new Error(RECONNECT);
    return;
  }
  try {
    // Start the popup while the user’s click is still active.
    await music.authorize();
    if (!music.isAuthorized || current !== session) throw new Error(RECONNECT);
    window.localStorage.setItem(OWNER, accountId);
  } catch {
    throw new Error("Apple Music didn’t connect. Allow pop-ups and approve access to try again.");
  }
}

export async function disconnectAppleMusic(): Promise<void> {
  if (!session) return;
  const { music, accountId } = session;
  try {
    const owner = window.localStorage.getItem(OWNER);
    if (owner && owner !== accountId) return;
    window.localStorage.removeItem(OWNER);
    await music.unauthorize();
  } catch {
    throw new Error("Apple Music couldn’t disconnect. Refresh the page and try again.");
  }
}

function connected() {
  if (!session?.music.isAuthorized || window.localStorage.getItem(OWNER) !== session.accountId) {
    throw new Error(RECONNECT);
  }
  return session;
}

function statusCode(error: unknown) {
  const e = error as {
    status?: number;
    response?: { status?: number };
    errors?: { status?: string }[];
    data?: { errors?: { status?: string }[] };
  };
  return Number(e?.status ?? e?.response?.status ?? e?.errors?.[0]?.status ?? e?.data?.errors?.[0]?.status);
}

export async function appleRequest(
  path: string,
  params: Record<string, string> = {},
  options?: Post,
): Promise<unknown> {
  if (!path.startsWith("/v1/")) throw new Error("Invalid Apple Music request.");
  const current = connected();
  let result;
  try {
    result = await current.music.api.music(path, params, options && {
      fetchOptions: { ...options, headers: { "Content-Type": "application/json" } },
    });
    if (statusCode(result) >= 400) throw result;
  } catch (error) {
    const status = statusCode(error);
    if (current !== session) throw new Error(RECONNECT);
    if (status === 401 || status === 403) {
      configured = undefined;
      await disconnectAppleMusic().catch(() => undefined);
      throw new Error(RECONNECT);
    }
    if (status === 429) throw new Error("Apple Music is busy. Please try again later.");
    throw new Error("Apple Music couldn’t complete the request. Please try again.");
  }
  if (current !== connected()) throw new Error(RECONNECT);
  return result?.data;
}

type Resource = {
  id?: string;
  type?: string;
  attributes?: {
    year?: number;
    name?: string;
    artistName?: string;
    albumName?: string;
    durationInMillis?: number;
    isrc?: string;
    artwork?: { url?: string };
  };
  relationships?: { song?: Page };
  views?: { "top-songs"?: Page };
};
type Page = { data?: Resource[]; next?: string };

export async function getStorefront(): Promise<string> {
  let id = connected().music.storefrontId;
  if (!id || !/^[a-z]{2}$/i.test(id)) {
    const storefront = await appleRequest("/v1/me/storefront") as Page;
    id = storefront?.data?.[0]?.id;
  }
  if (!id || !/^[a-z]{2}$/i.test(id)) throw new Error("Apple Music couldn’t find your storefront.");
  return id.toLowerCase();
}

function artworkUrl(template?: string) {
  if (!template) return;
  try {
    const url = new URL(template.replace(/\{[wh]\}/g, "160").replace("{f}", "jpg"));
    if (url.protocol === "https:" && url.hostname.endsWith(".mzstatic.com") &&
      !url.port && !url.username && !url.password) return url.href;
  } catch {
    // A malformed image shouldn't hide an otherwise rankable song.
  }
}

export async function getReplay(): Promise<{ year: string; songs: AppleTrack[] }> {
  const response = await appleRequest("/v1/me/music-summaries", {
    "filter[year]": "latest",
    "include[song-period-summaries]": "song",
    views: "top-songs",
  }) as Page;
  if (!Array.isArray(response?.data)) throw new Error("Apple Music couldn’t load Replay.");
  const summary = response.data[0];
  const value = String(summary?.attributes?.year ?? "");
  const year = /^\d{4}$/.test(value) ? value : "";
  const songs: AppleTrack[] = [];
  let page = summary?.views?.["top-songs"];
  const seen = new Set<string>();
  const cursors = new Set<string>();
  while (Array.isArray(page?.data)) {
    for (const entry of page.data) {
      // Replay rows have their own summary IDs, distinct from catalog song IDs.
      const song = entry?.type === "songs" ? entry : entry?.relationships?.song?.data?.[0];
      const id = song?.id;
      const attrs = song?.attributes;
      if (typeof id !== "string" || !/^[1-9]\d{0,14}$/.test(id) || seen.has(id)) continue;
      if (typeof attrs?.name !== "string" || !attrs.name.trim() ||
        typeof attrs.artistName !== "string" || !attrs.artistName.trim()) continue;
      seen.add(id);
      songs.push({
        id, title: attrs.name, artist: attrs.artistName, album: attrs.albumName,
        durationMs: attrs.durationInMillis, isrc: attrs.isrc, artwork: artworkUrl(attrs.artwork?.url),
      });
    }
    const next = page.next;
    if (!next?.startsWith("/v1/me/music-summaries/") || cursors.has(next)) break;
    cursors.add(next);
    page = await appleRequest(next) as Page;
  }
  return { year, songs };
}
