import type { Metadata } from "next";
import { ScreenPage, type ScreenPageProps } from "../_components/screen/ScreenPage";

const title = "Rank movies";
const description = "Watch trailers, compare your favorite movies head to head and share your movie ranking and tiers. Rank across all films or filter by genre.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, url: "/movies" },
  twitter: { card: "summary_large_image", title, description },
  keywords: ["movie ranker", "rank movies", "movie tier list", "film rankings"],
  alternates: { canonical: "/movies" },
};

export default function Movies({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="movies" searchParams={searchParams} />;
}
