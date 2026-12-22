// Canonical origin for metadata, sitemap and robots.
export const SITE_URL =
  process.env.NEXT_PUBLIC_BASE_URL ??
  (process.env.VERCEL_ENV === "production" ? "https://songranker.com" : undefined) ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const SITE_NAME = "Song Ranker";

// A path, never an origin. Normalize dot segments before checking for
// protocol-relative paths, since the result can become a Location header.
export function signInReturnPath(value?: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\t\r\n]/.test(value)) return null;
  const { pathname, search, hash } = new URL(value, SITE_URL);
  return pathname.startsWith("//") ? null : pathname + search + hash;
}

/** URL slug for an artist name: "Taylor Swift" → "taylor-swift". */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
