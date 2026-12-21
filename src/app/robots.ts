import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Fully public. Only machine endpoints and per-account pages stay out.
// /api/og stays crawlable: link-preview bots (Twitter/X) obey robots.txt and
// would otherwise drop the share-card images.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/og/"],
      disallow: ["/api/", "/admin/", "/claim", "/list", "/friends", "/invite/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
