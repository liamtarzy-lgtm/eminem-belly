import type { MetadataRoute } from "next";
import { getPopularArtists } from "@/lib/popular";
import { SITE_URL } from "@/lib/site";

// Rebuilt hourly so newly ranked artists get their page listed.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const artists = await getPopularArtists(500).catch(() => []);
  return [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/shows` },
    { url: `${SITE_URL}/movies` },
    { url: `${SITE_URL}/games`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    {
      url: `${SITE_URL}/games/guess-the-song`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: `${SITE_URL}/games/finish-the-bar`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.5,
    },
    ...artists.map((a) => ({
      url: `${SITE_URL}/rank/${a.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
  ];
}
