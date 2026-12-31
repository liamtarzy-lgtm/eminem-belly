import type { Metadata } from "next";
import { SignInButton } from "../_components/SignInButton";
import { Impression } from "../_components/Impression";
import { signInContext } from "@/lib/analytics/events";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to save your rankings and pick up where you left off.",
  robots: { index: false, follow: true },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const params = await searchParams;
  const from = typeof params.from === "string" ? params.from : undefined;
  const path = from?.split("?")[0];
  let message =
    "Sign in to save your ranking and see your full list. Anything you’ve ranked so far comes with you.";
  if (path === "/mobile/connect") {
    message = "Use the same Google account you use on SongRanker to sync your song rankings with this iPhone.";
  } else if (path === "/apple-music") {
    message = "Sign in to rank your favorite artists and playlists from Apple Music.";
  } else if (path === "/taste-cards/me") {
    message = "Sign in to see your overall taste card or find out how many more favorites to rank.";
  } else if (path === "/matchup/new") {
    message = "Sign in to send this matchup and get notified in Friends when someone answers.";
  } else if (path?.startsWith("/matchup/")) {
    message = "Sign in to answer this matchup. Only the sender will see your name and choice.";
  } else if (path?.startsWith("/song/")) {
    message = "Sign in to return to the song and rank it against your favorites.";
  } else if (path?.startsWith("/p/") || path?.startsWith("/u/")) {
    message = "Sign in to compare your rankings and send a friend request.";
  } else if (from?.startsWith("/share/")) {
    message = "Sign in to return to the shared ranking. You can decide whether to connect there.";
  } else if (path === "/friends") {
    message = "Sign in to find people by name, manage friend requests and compare rankings.";
  } else if (path?.startsWith("/friends/")) {
    message = "Sign in to see profiles and compare rankings with your friends.";
  } else if (path === "/shows" || path === "/movies" || path === "/books") {
    const category = path === "/shows" ? "TV show" : path === "/books" ? "book" : "movie";
    message = `Sign in to see your ${category} list, save it and pick up where you left off on any device.`;
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-8 px-6 py-16">
      <Impression name={signInContext(from).source === "list" ? "list_gate_viewed" : "sign_in_viewed"} {...signInContext(from)} />
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          Song<span className="text-(--accent-soft)">Ranker</span>
        </h1>
        <p className="mt-3 text-(--muted)">{message}</p>
      </div>

      <SignInButton next={from} />
      <p className="text-center text-xs text-neutral-400">Saved songs and Goodreads stars are always private.</p>
    </div>
  );
}
