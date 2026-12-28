import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { profilePath, sharedProfilePath } from "@/lib/friends/links";
import { getSharedProfile } from "@/lib/friends/profile";
import { getRequestState } from "@/lib/friends/requests";
import { getViewer } from "@/lib/session";
import { ProfileView } from "../../friends/[userId]/ProfileView";
import { RequestButtons } from "../../friends/RequestButtons";

type Props = { params: Promise<{ token: string }> };

const load = cache(async (token: string) => {
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const profile = await getSharedProfile(token, accountId);
  if (!profile) notFound();
  return { profile, accountId };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const { profile } = await load(token);
  const title = `${profile.name}’s rankings`;
  const description = profile.artists.length
    ? `Most-ranked artists include ${profile.artists.slice(0, 3).map((a) => a.label).join(", ")}. See what you have in common.`
    : "Compare your favorite songs, movies, TV shows and books on SongRanker.";
  return {
    title, description, robots: { index: false, follow: false }, referrer: "same-origin",
    openGraph: { title, description, url: sharedProfilePath(token) },
    twitter: { card: "summary", title, description },
  };
}

export default async function SharedProfilePage({ params }: Props) {
  const { token } = await params;
  const { profile, accountId } = await load(token);
  if (profile.own) redirect(profilePath(profile.id));
  const relationship = accountId && await getRequestState(accountId, profile.id);
  if (relationship && relationship.status === "friends") redirect(profilePath(profile.id));
  const action = accountId && relationship ? (
    <RequestButtons accountId={accountId} name={profile.name} target={{ userId: profile.id }} {...relationship} />
  ) : (
    <Link href={`/sign-in?from=${encodeURIComponent(sharedProfilePath(token))}`} className="py-2 text-sm font-medium text-(--accent-soft) hover:underline">
      Sign in to compare →
    </Link>
  );
  return <ProfileView profile={profile} viewerId={accountId} token={token} action={action} />;
}
