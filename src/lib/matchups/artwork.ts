import "server-only";
import sharp from "sharp";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function allowedArtwork(url: URL) {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  const { hostname, pathname } = url;
  if (hostname.endsWith(".dzcdn.net")) return pathname.startsWith("/images/cover/");
  if (hostname.endsWith(".mzstatic.com")) return true;
  if (hostname === "api.deezer.com") return /^\/album\/\d+\/image$/.test(pathname);
  if (hostname === "images.metahub.space") return pathname.startsWith("/poster/");
  if (hostname === "static.tvmaze.com") return pathname.startsWith("/uploads/images/");
  if (hostname === "covers.openlibrary.org") return pathname.startsWith("/b/");
  // Cover Art Archive redirects via archive.org to a regional storage node.
  if (hostname === "coverartarchive.org") return /^\/release(-group)?\//.test(pathname);
  if (hostname === "archive.org") return pathname.startsWith("/download/mbid-");
  return /^(ia|dn)\d+\.[a-z]{2}\.archive\.org$/.test(hostname) && /^\/\d+\/items\/mbid-/.test(pathname);
}

async function downloadArtwork(url: URL) {
  const signal = AbortSignal.timeout(3000);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!allowedArtwork(url)) return null;
    const response = await fetch(url, {
      redirect: "manual", credentials: "omit", cache: "no-store", signal,
      headers: { Accept: "image/jpeg, image/png, image/webp" },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) return null;
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_BYTES) {
      await response.body?.cancel();
      return null;
    }
    // A CDN may omit Content-Length or return compressed content.
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  }
  return null;
}

export async function matchupArtwork(image: string | null): Promise<string | null> {
  if (!image) return null;
  try {
    const bytes = await downloadArtwork(new URL(image));
    if (!bytes) return null;
    // Only pass raster images to the decoder, even if a CDN mislabels a response.
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const png = bytes.toString("hex", 0, 8) === "89504e470d0a1a0a";
    const webp = bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP";
    if (!jpeg && !png && !webp) return null;
    const output = await sharp(bytes, { limitInputPixels: 16_000_000 })
      .timeout({ seconds: 1 }).autoOrient()
      .resize(480, 480, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    return `data:image/jpeg;base64,${output.toString("base64")}`;
  } catch {
    // One unavailable cover should never break the whole link preview.
    return null;
  }
}
