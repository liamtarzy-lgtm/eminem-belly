"use client";

import type { AppleTrack } from "./types";
import { beginHandoff, endHandoff, pendingHandoff } from "./return";

type Post = { method: "POST"; body: string };
type Music = {
  isAuthorized: boolean;
  storefrontId?: string;
  addEventListener?(event: string, listener: () => void): void;
  removeEventListener?(event: string, listener: () => void): void;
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
const INCOMPLETE = "Apple Music hasn’t confirmed access yet.";
const STORAGE_ERROR = "Allow website data for SongRanker to remember your Apple Music connection.";

export class MusicConnectionError extends Error {}
export class ReplayUnavailableError extends Error {
  constructor() { super("Apple Music Replay is unavailable."); }
}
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

// A failed request for a particular feature (for example Replay) doesn't
// mean that the listener's entire Apple Music session has expired.
async function verifyListener(music: Music) {
  try {
    const response = await music.api.music("/v1/me/storefront", {});
    if (statusCode(response) >= 400) throw response;
    const page = response.data as Page | undefined;
    if (!/^[a-z]{2}$/i.test(page?.data?.[0]?.id ?? "")) throw new Error(LOAD_ERROR);
    return music.isAuthorized;
  } catch (error) {
    const status = statusCode(error);
    if (status === 401 || status === 403) return false;
    throw new Error(LOAD_ERROR);
  }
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
  const returning = pendingHandoff(accountId);
  // A mobile return can arrive via the SDK's stored session or return URL
  // after the previous instance stopped receiving popup events.
  if (!configured || Date.now() >= configured.expires || (returning && !configured.music.isAuthorized)) {
    const sdk = await loadMusicKit();
    const music = await sdk.configure({
      developerToken: token,
      app: { name: "SongRanker", build: "1.0.0" },
    });
    // The server issues one-hour developer tokens. Refresh before expiry.
    configured = { music, expires: Date.now() + 55 * 60_000 };
  }
  const { music } = configured;
  const owner = window.localStorage.getItem(OWNER);
  if (music.isAuthorized && !owner && returning) {
    // A status event may precede a failed storefront lookup. Require Apple
    // to confirm listener access before claiming a recovered session.
    const valid = await verifyListener(music);
    if (!pendingHandoff(accountId) || window.localStorage.getItem(OWNER)) throw new Error(RECONNECT);
    if (valid) window.localStorage.setItem(OWNER, accountId);
    else {
      await music.unauthorize();
      if (music.isAuthorized) throw new Error(RECONNECT);
    }
    endHandoff();
  } else if (music.isAuthorized && owner !== accountId) {
    endHandoff();
    window.localStorage.removeItem(OWNER);
    await music.unauthorize();
    if (music.isAuthorized) throw new Error(LOAD_ERROR);
  } else {
    if (!music.isAuthorized && owner) window.localStorage.removeItem(OWNER);
    if (!returning || music.isAuthorized) endHandoff();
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

// Apple may return to the original tab without settling the popup promise.
// Give the normal SDK flow time to finish, then check the actual session.
function authorize(music: Music): Promise<void> {
  return new Promise(resolve => {
    let away = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(finish, 120_000);
    function finish() {
      clearTimeout(deadline);
      clearTimeout(timer);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", visibility);
      music.removeEventListener?.("authorizationStatusDidChange", changed);
      resolve();
    }
    function leave() { away = true; }
    function resume() {
      if (!away || document.hidden) return;
      away = false;
      clearTimeout(timer);
      timer = setTimeout(finish, 2000);
    }
    function visibility() { if (document.hidden) leave(); else resume(); }
    function changed() {
      if (!music.isAuthorized) return;
      clearTimeout(timer);
      timer = setTimeout(finish, 2000);
    }
    window.addEventListener("blur", leave);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", visibility);
    music.addEventListener?.("authorizationStatusDidChange", changed);
    // No await before this call. Safari requires the original tap.
    try { music.authorize().then(finish, finish); } catch { finish(); }
  });
}

export async function connectAppleMusic(): Promise<void> {
  const current = session;
  if (!current) throw new Error(LOAD_ERROR);
  const { music, accountId } = current;
  try {
    const owner = window.localStorage.getItem(OWNER);
    if (owner && owner !== accountId) throw new MusicConnectionError(RECONNECT);
    if (!music.isAuthorized) {
      window.localStorage.removeItem(OWNER);
      beginHandoff(accountId);
    }
  } catch (error) {
    if (error instanceof MusicConnectionError) throw error;
    throw new MusicConnectionError(STORAGE_ERROR);
  }
  if (!music.isAuthorized) await authorize(music);
  if (!music.isAuthorized) await new Promise(resolve => setTimeout(resolve, 500));
  if (session !== current) throw new MusicConnectionError(RECONNECT);
  try {
    // Also revalidate the signed-in SongRanker viewer on return. Never open
    // a second popup, or send the listener token to the SongRanker server.
    if (await prepareAppleMusic(accountId)) return;
  } catch {
    throw new MusicConnectionError("Couldn’t verify the connection. Check your SongRanker sign-in and try again.");
  }
  throw new MusicConnectionError(INCOMPLETE);
}

export async function disconnectAppleMusic(): Promise<void> {
  if (!session) return;
  const { music, accountId } = session;
  try {
    const owner = window.localStorage.getItem(OWNER);
    endHandoff();
    if (owner && owner !== accountId) return;
    window.localStorage.removeItem(OWNER);
    await music.unauthorize();
  } catch {
    throw new Error("Apple Music couldn’t disconnect. Refresh the page and try again.");
  }
}

function connected() {
  if (!session?.music.isAuthorized || window.localStorage.getItem(OWNER) !== session.accountId) {
    throw new MusicConnectionError(RECONNECT);
  }
  return session;
}

function statusCode(error: unknown) {
  const e = error as {
    status?: number;
    response?: { status?: number };
    errors?: { status?: string }[];
    data?: { status?: number; errors?: { status?: string }[] };
  };
  return Number(e?.status ?? e?.response?.status ?? e?.data?.status ?? e?.errors?.[0]?.status ?? e?.data?.errors?.[0]?.status);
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
    if (current !== session) throw new MusicConnectionError(RECONNECT);
    const replay = path.startsWith("/v1/me/music-summaries");
    if (replay && (status === 404 || (status === 400 && params.views === "top-artists"))) {
      throw new ReplayUnavailableError();
    }
    if (status === 401 || status === 403) {
      if (replay && await verifyListener(current.music)) {
        if (current !== connected()) throw new MusicConnectionError(RECONNECT);
        throw new ReplayUnavailableError();
      }
      if (current !== session) throw new MusicConnectionError(RECONNECT);
      configured = undefined;
      await disconnectAppleMusic().catch(() => undefined);
      throw new MusicConnectionError(RECONNECT);
    }
    if (status === 429) throw new Error("Apple Music is busy. Please try again later.");
    throw new Error("Apple Music couldn’t complete the request. Please try again.");
  }
  if (current !== connected()) throw new MusicConnectionError(RECONNECT);
  return result?.data;
}

export type AppleResource = {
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
    playParams?: { catalogId?: string };
  };
  relationships?: { song?: Page; artist?: Page; catalog?: Page };
  views?: { "top-songs"?: Page; "top-artists"?: Page };
};
type Page = { data?: AppleResource[]; next?: string };

export async function getStorefront(): Promise<string> {
  let id = connected().music.storefrontId;
  if (!id || !/^[a-z]{2}$/i.test(id)) {
    const storefront = await appleRequest("/v1/me/storefront") as Page;
    id = storefront?.data?.[0]?.id;
  }
  if (!id || !/^[a-z]{2}$/i.test(id)) throw new Error("Apple Music couldn’t find your storefront.");
  return id.toLowerCase();
}

export function artworkUrl(template?: string) {
  if (!template) return;
  try {
    const url = new URL(template.replace(/\{[wh]\}/g, "160").replace("{f}", "jpg"));
    if (url.protocol === "https:" && url.hostname.endsWith(".mzstatic.com") &&
      !url.port && !url.username && !url.password) return url.href;
  } catch {
    // A malformed image shouldn't hide an otherwise rankable song.
  }
}

export async function getReplayItems(kind: "song" | "artist") {
  const view = `top-${kind}s` as const;
  const response = await appleRequest("/v1/me/music-summaries", {
    "filter[year]": "latest",
    [`include[${kind}-period-summaries]`]: kind,
    views: view,
  }) as Page;
  if (response == null) throw new ReplayUnavailableError();
  if (!Array.isArray(response?.data)) throw new Error("Apple Music couldn’t load Replay.");
  const summary = response.data[0];
  const value = String(summary?.attributes?.year ?? "");
  const year = /^\d{4}$/.test(value) ? value : "";
  const items: AppleResource[] = [];
  let page = summary?.views?.[view];
  const cursors = new Set<string>();
  while (Array.isArray(page?.data)) {
    for (const entry of page.data) {
      // A period summary's own ID isn't a catalog ID.
      const item = entry?.type === kind + "s" ? entry : entry?.relationships?.[kind]?.data?.[0];
      if (item) items.push(item);
    }
    const next = page.next;
    if (typeof next !== "string" || !next.startsWith("/v1/me/music-summaries/") || cursors.has(next)) break;
    const path = new URL(next, "https://api.music.apple.com").pathname;
    if (!path.startsWith("/v1/me/music-summaries/") || !path.endsWith("/" + view)) break;
    cursors.add(next);
    page = await appleRequest(next) as Page;
  }
  return { year, items };
}

export async function getReplay(): Promise<{ year: string; songs: AppleTrack[] }> {
  const { year, items } = await getReplayItems("song");
  const songs: AppleTrack[] = [];
  const seen = new Set<string>();
  for (const { id, attributes: attrs } of items) {
    if (typeof id !== "string" || !/^[1-9]\d{0,14}$/.test(id) || seen.has(id)) continue;
    if (typeof attrs?.name !== "string" || !attrs.name.trim() ||
      typeof attrs.artistName !== "string" || !attrs.artistName.trim()) continue;
    seen.add(id);
    songs.push({
      id, title: attrs.name, artist: attrs.artistName, album: attrs.albumName,
      durationMs: attrs.durationInMillis, isrc: attrs.isrc, artwork: artworkUrl(attrs.artwork?.url),
    });
  }
  return { year, songs };
}
