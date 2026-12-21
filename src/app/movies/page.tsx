import type { Metadata } from "next";
import { ScreenPage, type ScreenPageProps } from "../_components/screen/ScreenPage";

export const metadata: Metadata = {
  title: "Rank movies",
  description: "Compare your favorite movies head to head and see your ranking by genre or across all films.",
  alternates: { canonical: "/movies" },
};

export default function Movies({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="movies" searchParams={searchParams} />;
}
