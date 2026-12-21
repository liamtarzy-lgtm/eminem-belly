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

export function screenPath(kind: ScreenKind, genre: string | null, list = false) {
  const params = new URLSearchParams();
  if (list) params.set("view", "list");
  if (genre) params.set("genre", genre);
  return `/${kind}${params.size ? `?${params}` : ""}`;
}
