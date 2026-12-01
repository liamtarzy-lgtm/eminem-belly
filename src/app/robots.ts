import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Fully public. Only machine endpoints and per-account pages stay out.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin/", "/claim", "/list"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
