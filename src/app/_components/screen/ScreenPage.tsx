import type { Metadata } from "next";
import Link from "next/link";
import { SITE_NAME } from "@/lib/site";
import { getViewer } from "@/lib/session";
import { screenSharePath } from "@/lib/friends/screen-share";
import { getVisibility } from "@/lib/friends/visibility";
import { publicListPath } from "@/lib/friends/links";
import { bookPicks } from "@/lib/books/catalog";
import { initialPicks } from "@/lib/screen/catalog";
import { getOwnScreenRanking, readScreenQueue, screenRankingCount } from "@/lib/screen/data";
import { screenDestination } from "@/lib/screen/navigation";
import { screenLabel, screenNoun, screenPath, type ScreenKind } from "@/lib/screen/types";
import { FriendsWhoRanked } from "../FriendsWhoRanked";
import { Impression } from "../Impression";
import { SignInButton } from "../SignInButton";
import { MIN_TIER_ITEMS } from "../TierGrid";
import { ScreenRanker } from "./ScreenRanker";

export type ScreenPageProps = {
  searchParams: Promise<{ genre?: string; view?: string }>;
};

export async function screenMetadata(
  kind: ScreenKind,
  searchParams: ScreenPageProps["searchParams"],
): Promise<Metadata> {
  const { view, genre } = await searchParams;
  const movies = kind === "movies";
  const title = `${kind === "books" ? "Book" : movies ? "Movie" : "TV Show"} Ranker & Tier List Maker | ${SITE_NAME}`;
  const description = kind === "books"
    ? "Rank books head to head. Search by title or author, import Goodreads ratings, break ties and share your book list or tiers with friends."
    : movies
      ? "Rank movies head to head for free. Watch trailers, pick a winner or call a tie, then filter your list by genre and share your movie tiers with friends."
      : "Rank TV shows head to head, from entire series to individual seasons of select anthologies. Build a TV show tier list for free and share it with friends.";
  const url = `/${kind}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: SITE_NAME, title, description, url },
    twitter: { card: "summary_large_image", title, description },
    // Keep the public picker discoverable. Personal lists and filters have no separate search pages.
    ...((view !== undefined || genre !== undefined) && { robots: { index: false, follow: true } }),
  };
}

function RankingGuide({ kind }: { kind: ScreenKind }) {
  const movies = kind === "movies";
  return (
    <details className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-400">
      <summary className="w-fit cursor-pointer py-1 font-medium text-neutral-300 hover:text-foreground">
        {movies ? "How to make a movie tier list" : "How to rank TV shows and seasons"}
      </summary>
      <div className="mt-1 space-y-2 rounded-xl border border-(--border) bg-(--surface) p-4">
        {movies ? (
          <p>
            Would you rather rewatch <i>Alien</i> or <i>Aliens</i>? Search for each movie, then pick
            a winner or call a tie. Filter by genre to see how your sci-fi picks stack up within
            your full movie ranking.
          </p>
        ) : (
          <p>
            Start with two favorites like <i>Breaking Bad</i> and <i>Better Call Saul</i>. Pick a
            winner or call a tie. For anthologies like <i>Fargo</i>, look for <strong>Seasons</strong>{" "}
            to rank the entire series or compare individual seasons.
          </p>
        )}
        <p>
          Rank as a guest, then sign in with Google to view and share your list.
          Once you’ve ranked {MIN_TIER_ITEMS} titles, select <strong>Tiers</strong> to see them grouped by rank.
        </p>
        <nav aria-label="More rankings" className="flex flex-wrap gap-x-4 gap-y-1 font-medium text-(--accent-soft) [&_a:hover]:underline">
          <Link href={movies ? "/shows" : "/movies"}>{movies ? "Rank TV shows" : "Rank movies"}</Link>
          <Link href="/books">Rank books</Link>
          <Link href="/">Rank songs</Link>
          <Link href="/artists">Browse artists</Link>
        </nav>
      </div>
    </details>
  );
}

export async function ScreenPage({ kind, searchParams }: ScreenPageProps & { kind: ScreenKind }) {
  const [viewer, params] = await Promise.all([getViewer(), searchParams]);
  const { genre, view, accountId, signInNext } = screenDestination(kind, params, viewer);
  // Gate both personal views before loading list data. Guest comparisons and
  // viewing a friend's shared list remain available without signing in.
  if (signInNext && view) {
    const count = viewer ? await screenRankingCount(viewer.userId, kind) : 0;
    const noun = screenNoun(kind);
    const label = view === "tiers" ? "tier list" : "ranking";
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 py-12 text-center">
        <Impression name="list_gate_viewed" kind={kind} view={view} />
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {count ? `Your ${noun} ${label} is waiting` : `Your ${noun} ${label}`}
          </h1>
          <p className="mt-2 text-(--muted)">
            {count
              ? `You’ve ranked ${count} ${count === 1 ? noun : screenLabel(kind)}. Sign in to save your picks, see your ${label} and share it with friends.`
              : "Rank as a guest or sign in to see your saved picks."}
          </p>
        </div>
        <SignInButton next={signInNext} primary />
        <Link href={screenPath(kind, genre)} className="text-sm text-(--muted) hover:text-foreground">
          ← {count ? "Keep ranking" : `Rank ${screenLabel(kind)}`}
        </Link>
      </div>
    );
  }
  const [ranking, queue, picks, visibility] = await Promise.all([
    viewer ? getOwnScreenRanking(viewer.userId, kind) : [],
    viewer
      ? readScreenQueue(viewer.userId, kind, view && kind !== "shows" ? 1 : -1)
      : { items: [], remaining: 0 },
    view ? { items: [], nextOffset: null } : kind === "books" ? bookPicks("") : initialPicks(kind, genre),
    accountId ? getVisibility(accountId, kind) : null,
  ]);
  return (
    <ScreenRanker
      key={`${kind}-${genre}-${view}`}
      kind={kind}
      genre={genre}
      view={view}
      accountId={accountId}
      visibility={visibility}
      sharePath={view && ranking.length && accountId && visibility?.audience !== "private"
        ? visibility?.audience === "public" ? publicListPath(accountId, kind) : screenSharePath(accountId, kind)
        : null}
      ranking={ranking}
      queue={queue.items}
      remaining={queue.remaining}
      picks={picks}
    >
      {view && <Impression name="list_viewed" kind={kind} view={view} />}
      {kind !== "books" && !accountId && !view && !genre && ranking.length === 0 && <RankingGuide kind={kind} />}
      <FriendsWhoRanked list={kind} label={screenLabel(kind)} />
    </ScreenRanker>
  );
}
