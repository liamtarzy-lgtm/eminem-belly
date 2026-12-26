import { ScreenPage, screenMetadata, type ScreenPageProps } from "../_components/screen/ScreenPage";

export function generateMetadata({ searchParams }: ScreenPageProps) {
  return screenMetadata("shows", searchParams);
}

export default function Shows({ searchParams }: ScreenPageProps) {
  return <ScreenPage kind="shows" searchParams={searchParams} />;
}
