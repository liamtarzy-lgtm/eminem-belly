import { ScreenPage, screenMetadata, type ScreenPageProps } from "../_components/screen/ScreenPage";

export function generateMetadata({ searchParams }: ScreenPageProps) {
  return screenMetadata("movies", searchParams);
}

export default function Movies({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="movies" searchParams={searchParams} />;
}
