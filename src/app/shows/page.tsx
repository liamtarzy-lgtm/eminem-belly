import type { Metadata } from "next";
import { ScreenPage, type ScreenPageProps } from "../_components/screen/ScreenPage";

const title = "Rank TV shows";
const description = "Watch trailers, compare your favorite TV shows head to head and share your ranking and tiers. Rank across all shows or filter by genre.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, url: "/shows" },
  twitter: { card: "summary_large_image", title, description },
  keywords: ["TV show ranker", "rank TV shows", "TV show tier list"],
  alternates: { canonical: "/shows" },
};

export default function Shows({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="shows" searchParams={searchParams} />;
}
