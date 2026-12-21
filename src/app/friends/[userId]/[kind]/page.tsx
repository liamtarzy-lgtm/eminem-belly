import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getViewerRanks } from "@/lib/friends/comparison";
import { getScreenRanking } from "@/lib/screen/data";
import { isScreenKind } from "@/lib/screen/types";
import { requireAccountId } from "@/lib/session";
import { TitleList } from "../../../_components/screen/TitleList";

export const metadata: Metadata = {
  title: "Friend’s ranking",
  robots: { index: false, follow: false },
};

export default async function FriendRanking({
  params,
}: {
  params: Promise<{ userId: string; kind: string }>;
}) {
  const { userId, kind } = await params;
  if (!isScreenKind(kind)) notFound();
  const viewerId = await requireAccountId(`/friends/${encodeURIComponent(userId)}/${kind}`);
  const viewerRanks = await getViewerRanks({ userId: viewerId, isGuest: false }, userId, kind);
  if (!viewerRanks) notFound();
  const [user, items] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getScreenRanking(userId, kind),
  ]);
  if (!user) notFound();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8 sm:px-6">
      <Link href="/friends" className="text-sm font-medium text-(--accent-soft)">
        ← Friends
      </Link>
      <h1 className="text-3xl font-bold tracking-tight wrap-anywhere">
        {user.name || "Your friend"}’s {kind === "shows" ? "TV shows" : "movies"}
      </h1>
      {items.length ? <TitleList items={items} viewerRanks={viewerRanks} /> : <p>No rankings yet.</p>}
    </div>
  );
}
