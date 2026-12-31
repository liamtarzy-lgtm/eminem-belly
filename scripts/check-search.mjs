// node scripts/check-search.mjs [--local]  (production canonical URLs in both modes)
// Checks public HTML, not whether a search engine has indexed a URL.
import { setTimeout as pause } from "node:timers/promises";

const production = "https://songranker.com";
const local = process.argv[2] === "--local";
if (process.argv.length > (local ? 3 : 2)) throw Error("Usage: node scripts/check-search.mjs [--local]");
const origin = local ? "http://127.0.0.1:3182" : production;
// Only request public application pages. Never follow arbitrary links from XML or HTML.
const allowed = /^\/(?:artists|movies|shows|books|play|taste-cards|games(?:\/guess-the-song|\/finish-the-bar)?|rank\/[a-z0-9-]+)?$/;
// Account URLs are discovered through the sitemap. Validate their shapes
// without bulk-requesting people's pages or printing account IDs in logs.
const rankingPage = /^\/(?:u\/(?!guest_)[\w-]+(?:\/(?:movies|shows|books))?|share\/(?!guest_)[\w-]+(?:\?list=(?:all|a%3A[1-9]\d*))?)$/;
const errors = new Map();
const graph = new Map();
const missing = [];

function issue(path, message) {
  if (!errors.has(path)) errors.set(path, []);
  errors.get(path).push(message);
}

async function read(path, type) {
  try {
    const response = await fetch(origin + path, {
      credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(18000),
      headers: { "user-agent": "SongRanker-SearchCheck/1.0" },
    });
    if (response.status !== 200) throw Error(`HTTP ${response.status}`);
    if (!response.headers.get("content-type")?.includes(type)) throw Error(`expected ${type}`);
    if (type === "text/html" && /\b(noindex|none)\b/i.test(response.headers.get("x-robots-tag") ?? "")) {
      issue(path, "X-Robots-Tag excludes indexing");
    }
    return await response.text();
  } catch (error) {
    issue(path, error.message);
    return "";
  }
}

// Next emits quoted attributes and can stream metadata after the closing head.
function attr(tag, key) {
  return tag.match(new RegExp(`\\s${key}=["']([^"']*)["']`, "i"))?.[1] ?? "";
}

function songList(value) {
  if (Array.isArray(value)) return value.some(songList);
  if (!value || typeof value !== "object") return false;
  return value["@type"] === "ItemList" && Array.isArray(value.itemListElement)
    ? value.itemListElement.some(row => row?.item?.["@type"] === "MusicRecording" && row.item.name)
    : Object.values(value).some(songList);
}

async function inspect(path) {
  const raw = await read(path, "text/html");
  if (!raw) return;
  let songs = false;
  let siteName = false;
  const html = raw.replace(/<!--[\s\S]*?-->/g, "").replace(/(<script\b[^>]*>)([\s\S]*?)<\/script>/gi, (_, tag, body) => {
    if (attr(tag, "type") === "application/ld+json") {
      try {
        const data = JSON.parse(body);
        songs ||= songList(data);
        siteName ||= (data["@graph"] ?? [data]).some((entry) =>
          entry["@type"] === "WebSite" && entry.name === "SongRanker" && entry.url === production + "/" &&
          entry.alternateName?.includes("songranker.com"));
      } catch {
        issue(path, "invalid JSON-LD");
      }
    }
    return "";
  });
  if (path.startsWith("/rank/") && !songs) missing.push(path);
  if (path === "/" && !siteName) issue(path, "missing SongRanker WebSite data");
  if (!/<title>[^<]*SongRanker[^<]*<\/title>/i.test(html)) issue(path, "missing branded title");
  if (!/<h1\b/i.test(html)) issue(path, "missing main heading");
  const tags = html.match(/<(?:meta|link)\b[^>]*>/gi) ?? [];
  if (!tags.some(tag => attr(tag, "name") === "description" && attr(tag, "content"))) {
    issue(path, "missing description");
  }
  const canonical = tags.filter(tag => attr(tag, "rel") === "canonical");
  const og = tags.filter(tag => attr(tag, "property") === "og:url");
  const expected = production + path;
  const normalized = (tag, key) => {
    const value = attr(tag, key);
    return URL.canParse(value) ? new URL(value).href : value;
  };
  if (canonical.length !== 1 || normalized(canonical[0], "href") !== expected) issue(path, "check canonical");
  if (og.length !== 1 || normalized(og[0], "content") !== expected) issue(path, "check og:url");
  if (tags.some(tag => /^(robots|googlebot)$/i.test(attr(tag, "name")) && /\b(noindex|none)\b/i.test(attr(tag, "content")))) {
    issue(path, "meta excludes indexing");
  }
  const links = [];
  for (const tag of html.match(/<a\s[^>]*>/gi) ?? []) {
    const href = attr(tag, "href");
    if (!href || /\bnofollow\b/i.test(attr(tag, "rel"))) continue;
    if (!URL.canParse(href, production + path)) continue;
    const url = new URL(href, production + path);
    if ([production, origin].includes(url.origin) && !url.search && paths.has(url.pathname)) links.push(url.pathname);
  }
  graph.set(path, links);
}

const robots = await read("/robots.txt", "text/plain");
if (!robots.includes(`Sitemap: ${production}/sitemap.xml`)) issue("/robots.txt", "missing sitemap");
const xml = await read("/sitemap.xml", "xml");
const paths = new Set();
const rankingPages = new Set();
for (const [, loc] of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
  const path = loc.slice(production.length);
  if (loc.startsWith(production) && rankingPage.test(path)) {
    if (rankingPages.has(path)) issue("/sitemap.xml", "duplicate ranking page");
    rankingPages.add(path);
    continue;
  }
  if (!loc.startsWith(production) || !allowed.test(path)) issue("/sitemap.xml", "unexpected URL skipped");
  else if (paths.has(path)) issue(path, "duplicate URL");
  else paths.add(path);
}
const artists = [...paths].filter(path => path.startsWith("/rank/"));
for (const path of ["/", "/artists", "/movies", "/shows", "/books", "/play", "/taste-cards", "/games", "/games/guess-the-song", "/games/finish-the-bar"]) {
  if (!paths.has(path)) issue("/sitemap.xml", `missing ${path}`);
}
if (!artists.length) issue("/sitemap.xml", "missing artist pages");
const blocked = [...robots.matchAll(/^disallow:\s*(\/\S*)/gim)].map(m => m[1]);
if ([...rankingPages].some(path => blocked.some(rule => path.startsWith(rule)))) {
  issue("/sitemap.xml", "public ranking page disallowed by robots.txt");
}
const queue = paths.values();
async function worker() {
  for (const path of queue) {
    if (blocked.some(rule => path.startsWith(rule))) issue(path, "disallowed by robots.txt");
    else await inspect(path);
    await pause(local ? 25 : 300);
  }
}
await Promise.all([worker(), worker()]);

const reached = new Set(["/"]);
for (const path of reached) {
  for (const target of graph.get(path) ?? []) reached.add(target);
}
const unreachable = artists.filter(path => !reached.has(path));
for (const path of paths) {
  if (!path.startsWith("/rank/") && !reached.has(path)) issue(path, "unreachable from home");
}
for (const [path, messages] of errors) console.error(path, [...new Set(messages)].join(", "));
console.log(`${rankingPages.size} public profile and ranking URLs in sitemap`);
console.log(`${origin} • ${graph.size}/${paths.size} HTML pages • ${artists.length - unreachable.length}/${artists.length} artists linked from home • ${missing.length} artist pages without a song ItemList • ${errors.size} URLs with errors`);
if (unreachable.length) console.error("Unreachable:", unreachable.join(" "));
if (missing.length) console.error("Missing songs:", missing.sort().join(" "));
if (errors.size || unreachable.length || missing.length) process.exitCode = 1;
