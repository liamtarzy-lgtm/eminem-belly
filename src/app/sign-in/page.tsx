import type { Metadata } from "next";
import { SignInButton } from "../_components/SignInButton";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to save your song rankings and pick up where you left off.",
  robots: { index: false, follow: true },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const invitation = typeof from === "string" && from.startsWith("/share/") && from.includes("request=");

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-8 px-6 py-16">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          Song<span className="text-(--accent)"> · </span>Ranker
        </h1>
        <p className="mt-3 text-(--muted)">
          {invitation
            ? "Sign in to review your friend request. You’ll choose whether to accept when you get back to the ranking."
            : from === "/friends"
              ? "Sign in to find your friends’ rankings and invite friends to see yours."
              : "Sign in to save your ranking and see your full list. Anything you’ve ranked so far comes with you."}
        </p>
      </div>

      <SignInButton next={from} />

      <p className="text-center text-xs text-(--muted)">
        Your friends can see your name, profile photo and rankings. Your saved songs stay private.
      </p>
    </div>
  );
}
