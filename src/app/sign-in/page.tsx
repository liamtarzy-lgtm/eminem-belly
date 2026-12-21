import type { Metadata } from "next";
import { SignInButton } from "../_components/SignInButton";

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
  if (from?.startsWith("/share/") && from.includes("request=")) {
    message =
      "Sign in to review your friend request. You’ll choose whether to accept when you get back to the ranking.";
  } else if (path === "/friends") {
    message = "Sign in to find your friends’ rankings and invite friends to see yours.";
  } else if (path === "/shows" || path === "/movies") {
    const category = path === "/shows" ? "TV show" : "movie";
    message = `Sign in to save your ${category} ranking and pick up where you left off on any device.`;
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-8 px-6 py-16">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          Song<span className="text-(--accent)"> · </span>Ranker
        </h1>
        <p className="mt-3 text-(--muted)">{message}</p>
      </div>

      <SignInButton next={from} />

      <p className="text-center text-xs text-(--muted)">
        Your friends can see your name, profile photo and rankings. Your saved songs stay private.
      </p>
    </div>
  );
}
