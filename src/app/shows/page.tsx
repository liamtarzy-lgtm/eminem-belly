import type { Metadata } from "next";
import { ScreenPage, type ScreenPageProps } from "../_components/screen/ScreenPage";

export const metadata: Metadata = {
  title: "Rank TV shows",
  description: "Rank your favorite TV shows head to head, across all genres or one at a time.",
  alternates: { canonical: "/shows" },
};

export default function Shows({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="shows" searchParams={searchParams} />;
}
