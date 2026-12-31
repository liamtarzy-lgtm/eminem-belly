import type { ProfileList } from "./profile";

export const overallGoals = { artists: 5, songsPerArtist: 10, movies: 10, shows: 10 } as const;

type Artist = Pick<ProfileList, "key" | "label" | "count">;

// The profile has already removed lists this viewer can't see. Calculate
// progress from that selection so the card can't reveal a hidden ranking.
export function overallUnlock({ artists, counts }: {
  artists: Artist[];
  counts: { movies: number; shows: number };
}) {
  const complete = new Set<Artist["key"]>();
  let nextArtist: Artist | null = null;
  for (const artist of artists) {
    if (!artist.key.startsWith("a:")) continue;
    if (artist.count >= overallGoals.songsPerArtist) complete.add(artist.key);
  }
  const artistsLeft = Math.max(0, overallGoals.artists - complete.size);
  if (artistsLeft) {
    for (const artist of artists) {
      if (artist.key.startsWith("a:") && !complete.has(artist.key) && artist.count > (nextArtist?.count ?? 0)) {
        nextArtist = artist;
      }
    }
  }
  const moviesLeft = Math.max(0, overallGoals.movies - counts.movies);
  const showsLeft = Math.max(0, overallGoals.shows - counts.shows);
  return {
    unlocked: !artistsLeft && !moviesLeft && !showsLeft,
    artistsLeft, moviesLeft, showsLeft, nextArtist,
  };
}

export function tasteCardHint(progress: ReturnType<typeof overallUnlock>) {
  if (progress.unlocked) return "Your card is ready. See what connects your favorites.";
  const { artistsLeft, moviesLeft, showsLeft, nextArtist } = progress;
  const goals: string[] = [];
  const remaining = (n: number, goal: number, noun: string) =>
    `${n} ${n < goal ? "more " : ""}${noun}${n === 1 ? "" : "s"}`;
  if (artistsLeft === 1 && nextArtist) {
    const songs = overallGoals.songsPerArtist;
    goals.push(`${remaining(songs - nextArtist.count, songs, "song")} by ${nextArtist.label}`);
  } else if (artistsLeft === 1) {
    goals.push(`${overallGoals.songsPerArtist} songs by 1 more artist`);
  } else if (artistsLeft) {
    goals.push(`${remaining(artistsLeft, overallGoals.artists, "artist")} (${overallGoals.songsPerArtist} songs each)`);
  }
  if (moviesLeft) goals.push(remaining(moviesLeft, overallGoals.movies, "movie"));
  if (showsLeft) goals.push(remaining(showsLeft, overallGoals.shows, "TV show"));
  return `Rank ${new Intl.ListFormat("en").format(goals)} to unlock your taste card.`;
}
