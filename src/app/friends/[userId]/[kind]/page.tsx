import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { areFriends } from "@/lib/friends/data";
import { getScreenRanking } from "@/lib/screen/data";
import { isScreenKind } from "@/lib/screen/types";
import { requireAccountId } from "@/lib/session";
import { SharedTitleList } from "../../../_components/screen/SharedTitleList";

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
  const listHref = `/friends/${encodeURIComponent(userId)}/${kind}`;
  const tiers = (await searchParams).view === "tiers";
  const viewerId = await requireAccountId(tiers ? `${listHref}?view=tiers` : listHref);
  if (!(await areFriends(viewerId, userId))) notFound();
  const [user, items, ranking] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getScreenRanking(userId, kind),
    getScreenRanking(viewerId, kind),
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
      {items.length ? (
        <SharedTitleList
          items={items}
          kind={kind}
          ranking={ranking}
          accountId={viewerId}
          listHref={listHref}
          tiers={tiers}
        />
      ) : (
        <p>No rankings yet.</p>
      )}
    </div>
  );
}
