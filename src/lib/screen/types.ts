export type ScreenKind = "shows" | "movies";
export type ScreenChoice = boolean | "tie";

export type ScreenTitle = {
  id: string;
  title: string;
  year: number | null;
  poster: string | null;
  genres: string[];
  // Belongs to a person's ranking, never to catalog metadata.
  tieGroup?: string | null;
};

// Keep remakes distinguishable in controls that don't show the poster.
export function screenTitleLabel({ title, year }: ScreenTitle) {
  return year ? `${title} (${year})` : title;
}

export const SCREEN_GENRES = [
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Documentary",
  "Drama",
  "Fantasy",
  "Horror",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Thriller",
] as const;

export function isScreenKind(value: unknown): value is ScreenKind {
  return value === "shows" || value === "movies";
}

export type ScreenGenre = (typeof SCREEN_GENRES)[number];

export function screenGenre(value: unknown): ScreenGenre | null {
  return typeof value === "string"
    ? (SCREEN_GENRES.find((genre) => genre.toLowerCase() === value.toLowerCase()) ?? null)
    : null;
}

export type ScreenListView = "list" | "tiers";

export function screenListView(value: unknown): ScreenListView | null {
  return value === "list" || value === "tiers" ? value : null;
}

export function screenPath(kind: ScreenKind, genre: string | null, view?: ScreenListView | null) {
  const params = new URLSearchParams();
  if (view) params.set("view", view);
  if (genre) params.set("genre", genre);
  return `/${kind}${params.size ? `?${params}` : ""}`;
}
