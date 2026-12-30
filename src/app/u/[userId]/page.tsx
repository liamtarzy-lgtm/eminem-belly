import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { profilePath, publicProfilePath } from "@/lib/friends/links";
import { getPublicProfile } from "@/lib/friends/profile";
import { getRequestState } from "@/lib/friends/requests";
import { getViewer } from "@/lib/session";
import { ProfileView } from "../../friends/[userId]/ProfileView";
import { RequestButtons } from "../../friends/RequestButtons";

type Props = { params: Promise<{ userId: string }> };

const load = cache(async (userId: string) => {
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const profile = await getPublicProfile(userId, accountId);
  if (!profile) notFound();
  return { profile, accountId };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { userId } = await params;
  const { profile } = await load(userId);
  const url = publicProfilePath(userId);
  const title = `${profile.name}’s rankings`;
  const lists = [...profile.artists, ...profile.general].slice(0, 3);
  const description = lists.length
    ? `Explore ${profile.name}’s top picks for ${lists.map((list) => list.label).join(", ")} and compare rankings.`
    : "Rank songs, movies, TV shows and books on SongRanker.";
  return {
    title, description, alternates: { canonical: url },
    robots: { index: lists.length > 0, follow: true },
    openGraph: { title, description, url, type: "profile" },
    twitter: { card: "summary", title, description },
  };
}

export default async function PublicProfilePage({ params }: Props) {
  const { userId } = await params;
  const { profile, accountId } = await load(userId);
  const own = accountId === userId;
  const relationship = accountId && !own ? await getRequestState(accountId, userId) : null;
  const action = accountId && relationship && relationship.status !== "friends" ? (
    <RequestButtons accountId={accountId} name={profile.name} target={{ userId }} {...relationship} />
  ) : (
    <Link className="py-2 text-sm font-medium text-(--accent-soft) hover:underline"
      href={accountId ? profilePath(userId) : `/sign-in?from=${encodeURIComponent(publicProfilePath(userId))}`}>
      {own ? "Manage profile" : accountId ? "View as a friend" : "Sign in to compare"} →
    </Link>
  );
  return <ProfileView publicView profile={profile} viewerId={accountId} action={action} />;
}
