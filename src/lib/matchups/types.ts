import type { ScreenKind } from "@/lib/screen/types";

export type MatchupKind = "songs" | ScreenKind;
export type MatchupItem = {
  id: string;
  title: string;
  subtitle: string | null;
  image: string | null;
  hasPreview: boolean;
};

type Label = { title: string; subtitle?: string | null };

// Covers and remakes can have the same title. Keep the artist, author or
// release year in compact text such as notifications in that case.
export function matchupLabels(left: Label, right: Label) {
  const label = (item: Label) => left.title === right.title && item.subtitle
    ? `${item.title} (${item.subtitle})` : item.title;
  return [label(left), label(right)] as const;
}
