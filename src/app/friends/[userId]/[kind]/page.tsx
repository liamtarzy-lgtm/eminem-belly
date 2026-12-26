import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { areFriends } from "@/lib/friends/data";
import { profileListPath, profilePath } from "@/lib/friends/links";
import { isScreenKind } from "@/lib/screen/types";
import { requireAccountId } from "@/lib/session";
import { ProfileScreenList } from "../../ProfileScreenList";

export const metadata: Metadata = {
  title: "Friend’s ranking",
  robots: { index: false, follow: false },
};

export default async function FriendRanking({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string; kind: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { userId, kind } = await params;
  if (!isScreenKind(kind)) notFound();
  const listHref = profileListPath(userId, kind);
  const tiers = (await searchParams).view === "tiers";
  const viewerId = await requireAccountId(tiers ? `${listHref}?view=tiers` : listHref);
  if (!(await areFriends(viewerId, userId))) notFound();
  return (
    <ProfileScreenList
      userId={userId} kind={kind} tiers={tiers} back={profilePath(userId)}
      viewer={{ userId: viewerId, isGuest: false }}
    />
  );
}
