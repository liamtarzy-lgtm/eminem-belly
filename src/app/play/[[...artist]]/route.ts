import { createHash } from "node:crypto";
import { analyticsEnabled } from "@/lib/analytics/events";
import artists from "../../../../mobile/artists.json";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import { playPage, type PlayArtist as Artist } from "../catalog";
import { roundScript } from "../round";
import { searchScript } from "../search";
import { commonStyles, pickerStyles, roundStyles } from "../styles";

function html(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function coverURL(url: string) {
  return /^https:\/\/[a-z0-9-]+\.dzcdn\.net\/images\/cover\/[\da-f]+\/\d+x\d+-[\d-]+\.jpg$/i.test(url)
    ? url.replace(/\/\d+x\d+-/, "/250x250-") : undefined;
}

function artistImage(artist: Artist, size: "medium" | "big") {
  // Deezer's profile image for this artist is a solid black square.
  if (artist.id === 230) return coverURL(artist.songs[0].artURL) ?? SITE_OG_IMAGE.url;
  return `https://api.deezer.com/artist/${Number(artist.id)}/image?size=${size}`;
}

function portrait(artist: Artist) {
  const { name, color } = artist;
  const tint = /^#[\da-f]{6}$/i.test(color) ? color : "#ff6059";
  const initials = name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join("");
  return `<span class="portrait" aria-hidden="true" style="--tint:${tint};--portrait:url(${artistImage(artist, "medium")})">${html(initials)}</span>`;
}

function chooser() {
  return `<h1>Pick an artist<span>.</span></h1>
    <p>Pick your favorites, then share your top five.</p>
    <div class="search" role="search">
      ${icon("M15.5 15.5 21 21 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0")}
      <input type="search" id="search" placeholder="Search any artist" aria-label="Search any artist"
        aria-controls="results" maxlength="100" enterkeyhint="search" autocomplete="off" spellcheck="false">
      <button id="clear" aria-label="Clear search" hidden>${icon("M6 6l12 12M18 6 6 18")}</button>
    </div>
    <p role="status" id="status"></p>
    <button id="retry" hidden>Try again</button>
    <nav id="results" aria-label="Search results" hidden></nav>
    <section id="featured">
      <h2>Featured artists</h2>
      <nav class="artists" aria-label="Featured artists">${artists.map(artist =>
        `<a href="/play/${encodeURIComponent(artist.slug)}" data-id="${artist.id}" data-name="${html(artist.name)}">${portrait(artist)}${html(artist.name)}</a>`
      ).join("")}</nav>
    </section>
    <script>${searchScript}</script>`;
}

function icon(path: string) {
  return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

function round(artist: Artist) {
  const songs = artist.songs.slice(0, 5);
  const name = html(artist.name);
  const templates = songs.map(({ title, album, artURL }) => {
    const url = coverURL(artURL);
    const cover = url ? `style="--cover:url(${url})"` : "";
    return `<template><span class="record" aria-hidden="true" ${cover}></span>
      <span class="track"><strong>${html(title)}</strong><small>${album === title ? "Single" : html(album || artist.name)}</small></span></template>`;
  }).join("");

  return `<div class="artist">${portrait(artist)}<b id="name">${name}</b><span id="progress"></span></div>
    <div class="meter" aria-hidden="true">${"<i></i>".repeat(songs.length)}</div>
    <noscript>Turn on JavaScript to rank these songs.</noscript>
    <h1 id="heading" tabindex="-1">Which song wins?</h1>
    <section id="match" hidden>
      <div aria-live="polite" aria-atomic="true">
        <button class="choice" id="challenger"></button>
        <div class="divider" aria-hidden="true">VS</div>
        <button class="choice" id="opponent"></button>
      </div>
      <button id="tie">${icon("M5 9h14M5 15h14")}It’s a tie</button>
    </section>
    <section id="result" hidden>
      <ol id="ranking"></ol>
      <button id="share">${icon("M12 15V2m-5 5 5-5 5 5M5 11H3v10h18V11h-2")}${songs.length === 5 ? "Share my top five" : "Share my ranking"}</button>
      <div id="notice" role="status"></div>
      <textarea id="manual" aria-label="Copy your ranking" hidden readonly rows="8"></textarea>
      <a class="full" href="${artist.slug ? "/rank/" + encodeURIComponent(artist.slug) : "/"}">${artist.slug ? "Rank more " + name + " songs" : "Open SongRanker"} ${icon("M5 12h14m-6-6 6 6-6 6")}</a>
    </section>
    <div class="controls">
      <button id="undo">${icon("M3 10h12a6 6 0 0 1 0 12h-4M9 4l-6 6 6 6")}Undo</button>
      <button id="replay" hidden>${icon("M3 4v6h6M3 10a9 9 0 1 1 2 9")}Play again</button>
    </div>
    ${templates}<script>${roundScript}</script>`;
}

// Return a single HTML document so links from social apps can start a round
// without loading the main site's layout, authentication or React runtime.
export async function GET(request: Request, context: { params: Promise<{ artist?: string[] }> }) {
  const { artist: path } = await context.params;
  const page = await playPage(path, new URL(request.url).searchParams);
  const artist = page.status === 200 ? page.artist : undefined;
  const url = SITE_URL + (page.status === 200 ? page.path : "/play");
  const count = artist && artist.songs.length < 5 ? artist.songs.length : "five";
  const title = artist ? `Rank ${count} ${html(artist.name)} songs` : "Rank five songs";
  const description = "Choose your favorite song in each matchup and share your ranking. No sign-up needed.";
  const scriptHash = createHash("sha256").update(artist ? roundScript : searchScript).digest("base64");
  const body = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#0b0b0d">
  <title>${title} | ${SITE_NAME}</title>
  <link rel="canonical" href="${url}">
  <meta name="description" content="${description}">
  <meta property="og:title" content="${title} | ${SITE_NAME}">
  <meta property="og:description" content="${description}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${artist ? artistImage(artist, "big") : SITE_OG_IMAGE.url}">
  <style>${commonStyles}${artist ? roundStyles : pickerStyles}</style>
</head>
<body${analyticsEnabled() ? " data-measure" : ""}>
  <main class="${artist ? "round" : "picker"}">
    <header>
      <a class="logo" href="/">Song<span>Ranker</span></a>
      ${artist ? '<a href="/play">Change artist</a>' : '<b>Quick play</b>'}
    </header>
    ${page.status !== 200 ? `<p class="error">${page.message} ${page.retry ? `<a href="${page.retry}">${page.status === 503 ? "Try again" : "Play current songs"}</a>` : ""}</p>` : ""}
    ${artist ? round(artist) : chooser()}
  </main>
  ${analyticsEnabled() ? '<iframe hidden title="Analytics" src="/api/analytics/frame" referrerpolicy="no-referrer"></iframe>' : ""}
</body>
</html>`;

  return new Response(body, {
    status: page.status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": page.status === 200 ? "public, max-age=60, s-maxage=3600" : "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": `default-src 'none'; connect-src 'self'; frame-src 'self'; img-src 'self' https://api.deezer.com https://*.dzcdn.net; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`,
    },
  });
}
