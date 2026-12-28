import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getViewerScreenRanking } from "@/lib/friends/comparison";
import { parseRequestRef } from "@/lib/friends/invitation";
import { screenSharePath, validScreenShare } from "@/lib/friends/screen-share";
import { getScreenRanking } from "@/lib/screen/data";
import { screenNoun, screenPath } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";
import { SITE_NAME } from "@/lib/site";
import { SharedTitleList } from "../../../../_components/screen/SharedTitleList";
import { FriendRequest } from "../../FriendRequest";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ userId: string; kind: string; signature: string }>;
  searchParams: Promise<{ request?: string | string[]; view?: string }>;
};

// Validate the link before looking up either the owner or the list, including
// for preview bots. Share only the selected category and the owner's name.
const sharedRanking = cache(async (userId: string, kind: string, signature: string) => {
  if (!validScreenShare(userId, kind, signature)) notFound();
  const [user, items] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getScreenRanking(userId, kind),
  ]);
  if (!user) notFound();
  const name = user.name || "Someone";
  const label = screenNoun(kind);
  const title = `${name}’s ${label} ranking`;
  return { name, title, items, kind, label, href: screenSharePath(userId, kind) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { userId, kind, signature } = await params;
  const { title, items, href } = await sharedRanking(userId, kind, signature);
  const description =
    items
      .slice(0, 3)
      .map((item) => item.title)
      .join(" · ") || title;
  const images = items[0]?.poster ? [items[0].poster] : [];
  return {
    title,
    description,
    referrer: "same-origin",
    robots: { index: false, follow: false },
    openGraph: { url: href, siteName: SITE_NAME, title, description, images },
    twitter: { card: "summary", title, description, images },
  };
}

export default async function ScreenSharePage({ params, searchParams }: Props) {
  const { userId, kind: rawKind, signature } = await params;
  const { name, title, items, href, kind, label } = await sharedRanking(userId, rawKind, signature);
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const options = await searchParams;
  const requestRef = parseRequestRef(options.request);
  const tiers = options.view === "tiers";
  if (accountId === userId) redirect(screenPath(kind, null, tiers ? "tiers" : "list"));
  const ranking = items.length ? await getViewerScreenRanking(viewer, userId, kind) : null;
  const listHref = requestRef ? `${href}?request=${requestRef}` : href;
  const publicHref = tiers ? `${href}?view=tiers` : href;
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-6 text-center">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
          {SITE_NAME}
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight wrap-anywhere sm:text-4xl">{title}</h1>
        <p className="mt-1 text-sm text-(--muted)">
          {items.length} {label}
          {items.length === 1 ? "" : "s"} ranked
        </p>
      </header>
      <FriendRequest
        senderId={userId}
        name={name}
        listKey={kind}
        requestRef={requestRef}
        publicHref={publicHref}
        requestHref={tiers && requestRef ? `${listHref}&view=tiers` : listHref}
      />
      {!items.length ? (
        <p className="text-center text-sm text-neutral-400">This list is empty.</p>
      ) : (
        <SharedTitleList
          items={items}
          kind={kind}
          ranking={ranking}
          accountId={accountId}
          listHref={listHref}
          tiers={tiers}
        />
      )}
      {ranking !== "reranking" && (
        <Link
          href={`/${kind}`}
          className="mx-auto mt-6 block w-fit rounded-full bg-(--accent) px-5 py-3 text-sm font-semibold text-white hover:bg-red-700"
        >
          Rank your favorite {label}s →
        </Link>
      )}
    </div>
  );
}
