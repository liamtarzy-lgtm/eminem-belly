import type { NextConfig } from "next";
import { SITE_URL } from "./src/lib/site";

const nextConfig: NextConfig = {
  async headers() {
    // Personal list previews still need to be fetched by messaging apps.
    return [{ source: "/api/og/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex" }] }];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www\\.songranker\\.com" }],
        destination: `${SITE_URL}/:path*`,
        permanent: true,
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "coverartarchive.org" },
      { protocol: "https", hostname: "archive.org" },
      { protocol: "https", hostname: "**.archive.org" },
      { protocol: "https", hostname: "**.mzstatic.com" },
      { protocol: "https", hostname: "**.dzcdn.net" },
      { protocol: "https", hostname: "api.deezer.com" },
      // The card canvas needs same-origin raster copies of catalog artwork.
      { protocol: "https", hostname: "images.metahub.space", pathname: "/poster/**", search: "" },
      { protocol: "https", hostname: "static.tvmaze.com", pathname: "/uploads/images/**", search: "" },
      { protocol: "https", hostname: "covers.openlibrary.org", pathname: "/b/**", search: "?default=false" },
      { protocol: "https", hostname: "i.gr-assets.com", pathname: "/images/S/compressed.photo.goodreads.com/books/**", search: "" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "**.googleusercontent.com" },
    ],
  },
};

export default nextConfig;
