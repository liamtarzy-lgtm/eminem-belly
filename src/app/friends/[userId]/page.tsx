import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { profilePath } from "@/lib/friends/links";
import { getRankingProfile } from "@/lib/friends/profile";
import { requireAccountId } from "@/lib/session";
import { ProfileView } from "./ProfileView";

export const metadata: Metadata = {
  title: "Ranking profile",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function ProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const viewerId = await requireAccountId(profilePath(userId));
  const profile = await getRankingProfile(viewerId, userId);
  if (!profile) notFound();

  return <ProfileView profile={profile} viewerId={viewerId} />;
}
