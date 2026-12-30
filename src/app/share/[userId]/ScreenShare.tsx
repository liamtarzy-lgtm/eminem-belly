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
import { publicListPath, publicProfilePath } from "@/lib/friends/links";
import { isScreenKind, screenNoun, screenPath } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";
import { SITE_NAME } from "@/lib/site";
import { getVisibility } from "@/lib/friends/visibility";
import { profileIdentity } from "@/lib/friends/requests";
import { MIN_TIER_ITEMS } from "../../_components/TierGrid";
import { SharedTitleList } from "../../_components/screen/SharedTitleList";
import { FriendRequest } from "./FriendRequest";

type Props = {
  params: Promise<{ userId: string; kind: string; signature?: string }>;
  searchParams: Promise<{ request?: string | string[]; view?: string; via?: string }>;
};

// The clean URL requires a public list. An old signed link can also
// open an unlisted one. Neither URL overrides a private setting.
const sharedRanking = cache(async (userId: string, kind: string, signature?: string) => {
  if (!isScreenKind(kind) || (signature !== undefined && !validScreenShare(userId, kind, signature))) notFound();
  const { profile, audience } = await getVisibility(userId, kind);
  if (audience === "private" || (!signature && audience !== "public")) notFound();
  const [user, items] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getScreenRanking(userId, kind),
  ]);
  if (!user || !items.length) notFound();
  const { name } = profileIdentity(user.name, null);
  const label = screenNoun(kind);
  const title = `${name}’s ${label} ranking`;
  const href = signature ? screenSharePath(userId, kind) : publicListPath(userId, kind);
  return { name, title, items, kind, label, href, profile };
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
    robots: { index: !signature, follow: !signature },
    ...(!signature && { alternates: { canonical: href } }),
    openGraph: { url: href, siteName: SITE_NAME, title, description, images },
    twitter: { card: "summary", title, description, images },
  };
}

export default async function ScreenSharePage({ params, searchParams }: Props) {
  const { userId, kind: rawKind, signature } = await params;
  const { name, title, items, href, kind, label, profile } = await sharedRanking(userId, rawKind, signature);
  const viewer = await getViewer();
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  const options = await searchParams;
  const requestRef = parseRequestRef(options.request);
  const tiers = options.view === "tiers";
  if (accountId === userId) redirect(screenPath(kind, null, tiers ? "tiers" : "list"));
  const ranking = await getViewerScreenRanking(viewer, userId, kind);
  const listHref = requestRef ? `${href}?request=${requestRef}` : href;
  const publicHref = tiers ? `${href}?view=tiers` : href;
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-6 text-center">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-(--accent-soft)">
          {profile === "public" ? (
            <Link href={publicProfilePath(userId)} className="hover:underline">{name}’s profile →</Link>
          ) : SITE_NAME}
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
        view={tiers && items.length >= MIN_TIER_ITEMS ? "tiers" : "list"}
        sharedLink={options.via === "share"}
        requestRef={requestRef}
        publicHref={publicHref}
        requestHref={tiers && requestRef ? `${listHref}&view=tiers` : listHref}
      />
      <SharedTitleList
        items={items}
        kind={kind}
        ranking={ranking}
        accountId={accountId}
        listHref={listHref}
        tiers={tiers}
      />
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
