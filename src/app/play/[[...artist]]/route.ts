import { createHash } from "node:crypto";
import artists from "../../../../mobile/artists.json";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import { roundScript } from "../round";
import { commonStyles, roundStyles } from "../styles";

type Artist = (typeof artists)[number];

function html(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function coverURL(url: string) {
  return /^https:\/\/cdn-images\.dzcdn\.net\/images\/cover\/[\da-f]+\/500x500-[\d-]+\.jpg$/i.test(url)
    ? url.replace("/500x500-", "/250x250-") : undefined;
}

function artistImage(artist: Artist, size: "medium" | "big") {
  // Deezer's profile image for this artist is a solid black square.
  if (artist.id === 230) return coverURL(artist.songs[0].artURL) ?? SITE_OG_IMAGE.url;
  return `https://api.deezer.com/artist/${Number(artist.id)}/image?size=${size}`;
}

function portrait(artist: Artist) {
  const { name, color } = artist;
  const tint = /^#[\da-f]{6}$/i.test(color) ? color : "#ff6059";
  const initials = name.split(" ").map(word => word[0]).join("");
  return `<span class="portrait" aria-hidden="true" style="--tint:${tint};--portrait:url(${artistImage(artist, "medium")})">${html(initials)}</span>`;
}

function chooser() {
  return `<h1>Pick an artist<span>.</span></h1>
    <p>Pick your favorites, then share your top five.</p>
    <nav class="artists" aria-label="Pick an artist">${artists.map(artist =>
      `<a href="/play/${encodeURIComponent(artist.slug)}">${portrait(artist)}${html(artist.name)}</a>`
    ).join("")}</nav>`;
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
      <span class="track"><strong>${html(title)}</strong><small>${album === title ? "Single" : html(album)}</small></span></template>`;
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
      <button id="share">${icon("M12 15V2m-5 5 5-5 5 5M5 11H3v10h18V11h-2")}Share my top five</button>
      <div id="notice" role="status"></div>
      <textarea id="manual" aria-label="Copy your ranking" hidden readonly rows="8"></textarea>
      <a class="full" href="/rank/${encodeURIComponent(artist.slug)}">Rank more ${name} songs ${icon("M5 12h14m-6-6 6 6-6 6")}</a>
    </section>
    <div class="controls">
      <button id="undo">${icon("M3 10h12a6 6 0 0 1 0 12h-4M9 4l-6 6 6 6")}Undo</button>
      <button id="replay" hidden>${icon("M3 4v6h6M3 10a9 9 0 1 1 2 9")}Play again</button>
    </div>
    ${templates}<script>${roundScript}</script>`;
}

// Return a single HTML document so links from social apps can start a round
// without loading the main site's layout, authentication or React runtime.
export async function GET(_request: Request, context: { params: Promise<{ artist?: string[] }> }) {
  const { artist: path } = await context.params;
  const artist = path?.length === 1 ? artists.find(entry => entry.slug === path[0]) : undefined;
  const missing = path && !artist;
  const url = SITE_URL + "/play" + (artist ? "/" + encodeURIComponent(artist.slug) : "");
  const title = artist ? `Rank five ${html(artist.name)} songs` : "Rank five songs";
  const description = "Choose your favorite song in each matchup and share your top five. No sign-up needed.";
  const scriptHash = createHash("sha256").update(roundScript).digest("base64");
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
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${artist ? artistImage(artist, "big") : SITE_OG_IMAGE.url}">
  <style>${commonStyles}${artist ? roundStyles : ""}</style>
</head>
<body>
  <main class="${artist ? "round" : "picker"}">
    <header>
      <a class="logo" href="/">Song<span>Ranker</span></a>
      ${artist ? '<a href="/play">Change artist</a>' : '<b>Quick play</b>'}
    </header>
    ${missing ? "<p>That round isn’t available. Try another artist.</p>" : ""}
    ${artist ? round(artist) : chooser()}
  </main>
</body>
</html>`;

  return new Response(body, {
    status: missing ? 404 : 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": `default-src 'none'; img-src 'self' https://api.deezer.com https://*.dzcdn.net; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`,
    },
  });
}
