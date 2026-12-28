import { ScreenPage, screenMetadata, type ScreenPageProps } from "../_components/screen/ScreenPage";

export function generateMetadata({ searchParams }: ScreenPageProps) {
  return screenMetadata("books", searchParams);
}

export default function Books({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="books" searchParams={searchParams} />;
}
