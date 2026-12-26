import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { sharedProfileOwner } from "@/lib/friends/profile-settings";
import { sharedProfilePath } from "@/lib/friends/links";
import { isScreenKind, screenPath } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";
import { ProfileScreenList } from "../../../friends/ProfileScreenList";

export const metadata: Metadata = {
  title: "Shared ranking",
  referrer: "same-origin",
  robots: { index: false, follow: false },
};

export default async function SharedProfileRanking({ params, searchParams }: {
  params: Promise<{ token: string; kind: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { token, kind } = await params;
  if (!isScreenKind(kind)) notFound();
  // Recheck the profile link on every visit, including deep links to tiers.
  const userId = await sharedProfileOwner(token);
  if (!userId) notFound();
  const viewer = await getViewer();
  const tiers = (await searchParams).view === "tiers";
  if (viewer?.userId === userId) redirect(screenPath(kind, null, tiers ? "tiers" : "list"));
  return <ProfileScreenList userId={userId} viewer={viewer} kind={kind} tiers={tiers} back={sharedProfilePath(token)} />;
}
