import { createHash } from "node:crypto";
import { analyticsEnabled } from "@/lib/analytics/events";

// Keep the tag in a document with a constant location, title and no referrer.
// GA enhanced measurement can otherwise inspect history, links and forms on
// pages whose URLs contain a private matchup token or a person's profile ID.
// Only the application's allowlisted events cross this boundary.
export function GET() {
  if (!analyticsEnabled()) return new Response(null, { status: 404 });
  const id = process.env.NEXT_PUBLIC_GA_ID!.trim();
  const script = `
if (parent !== window) {
  window.dataLayer = [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag("set", {send_page_view:false, allow_google_signals:false, allow_ad_personalization_signals:false});
  gtag("js", new Date());
  gtag("config", "${id}", {send_page_view:false});
  // Preserve coarse acquisition attribution without accepting any paths,
  // query strings, profile links, or arbitrary campaign values.
  const referrals = ["google.com", "bing.com", "duckduckgo.com", "instagram.com",
    "facebook.com", "threads.net", "reddit.com", "tiktok.com", "x.com", "t.co", "youtube.com"];
  let previous = "";
  try {
    const host = new URL(parent.document.referrer).hostname;
    const match = referrals.find(domain => host === domain || host.endsWith("." + domain));
    if (match) previous = "https://" + match + "/";
  } catch {}
  let current = "";
  function push([name, path, fields]) {
    const page_location = location.origin + path;
    const page_title = "SongRanker · " + (path === "/" ? "home" : path.slice(1));
    if (name === "page_view") {
      if (current) previous = current;
      current = page_location;
    }
    const page = {page_location, page_title, page_referrer:previous};
    if (name === "page_view") gtag("set", page);
    gtag("event", name, {...fields, ...page});
  }
  const queued = parent.songRankerHits;
  parent.songRankerHits = {push};
  if (Array.isArray(queued)) queued.forEach(push);
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://www.googletagmanager.com/gtag/js?id=${id}";
  document.head.append(tag);
}`;
  const hash = createHash("sha256").update(script).digest("base64");
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><title>SongRanker</title><script>${script}</script></head></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": `default-src 'none'; base-uri 'none'; frame-ancestors 'self'; script-src 'sha256-${hash}' https://www.googletagmanager.com; connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; img-src https://*.google-analytics.com https://*.googletagmanager.com`,
    },
  });
}
