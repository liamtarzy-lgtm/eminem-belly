import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getArtistDirectory } from "@/lib/popular";
import { SITE_URL } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Read the current catalog, including an artist just selected by a visitor.
  await connection();
  const { artists } = await getArtistDirectory();
  // These pages include live data without a reliable content-modification date.
  return [
    { url: `${SITE_URL}/` },
    { url: `${SITE_URL}/artists` },
    { url: `${SITE_URL}/shows` },
    { url: `${SITE_URL}/movies` },
    { url: `${SITE_URL}/books` },
    { url: `${SITE_URL}/games` },
    { url: `${SITE_URL}/games/guess-the-song` },
    { url: `${SITE_URL}/games/finish-the-bar` },
    ...artists.map((a) => ({ url: `${SITE_URL}/rank/${a.slug}` })),
  ];
}
