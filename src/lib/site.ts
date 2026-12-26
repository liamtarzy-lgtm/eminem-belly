// Public metadata always identifies the same site, including on preview builds.
export const SITE_URL = "https://songranker.com";
export const SITE_NAME = "SongRanker";
export const SITE_ALTERNATE_NAME = "Song Ranker";

// A path, never an origin. Normalize dot segments before checking for
// protocol-relative paths, since the result can become a Location header.
export function signInReturnPath(value?: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\t\r\n]/.test(value)) return null;
  const { pathname, search, hash } = new URL(value, SITE_URL);
  return pathname.startsWith("//") ? null : pathname + search + hash;
}

export const SITE_OG_IMAGE = {
  url: `${SITE_URL}/opengraph-image`,
  width: 1200,
  height: 630,
  type: "image/png",
  alt: `${SITE_NAME} — rank any artist's songs, head to head`,
};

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
