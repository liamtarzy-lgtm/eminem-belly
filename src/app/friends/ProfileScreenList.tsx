import { Impression } from "@/app/_components/Impression";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getViewerScreenRanking } from "@/lib/friends/comparison";
import { profileIdentity } from "@/lib/friends/requests";
import { getVisibility } from "@/lib/friends/visibility";
import { getScreenRanking } from "@/lib/screen/data";
import { screenLabel, type ScreenKind } from "@/lib/screen/types";
import type { Viewer } from "@/lib/session";
import { MIN_TIER_ITEMS } from "../_components/TierGrid";
import { SharedTitleList } from "../_components/screen/SharedTitleList";

// The route checks friendship or a live profile share before rendering.
export async function ProfileScreenList({ userId, viewer, kind, tiers, back }: {
  userId: string;
  viewer: Viewer | null;
  kind: ScreenKind;
  tiers: boolean;
  back: string;
}) {
  if ((await getVisibility(userId, kind)).audience === "private") notFound();
  const [user, items, ranking] = await Promise.all([
    db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get(),
    getScreenRanking(userId, kind),
    getViewerScreenRanking(viewer, userId, kind),
  ]);
  if (!user) notFound();
  const { name } = profileIdentity(user.name, null);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8 sm:px-6">
      {items.length > 0 && (
        <Impression
          name={back.startsWith("/friends/") ? "friend_list_viewed" : "shared_list_viewed"}
          source="profile" view={tiers && items.length >= MIN_TIER_ITEMS ? "tiers" : "list"} kind={kind} onceKey={userId}
        />
      )}
      <Link href={back} prefetch={false} className="w-fit text-sm font-medium text-(--accent-soft) hover:underline">
        ← Back to profile
      </Link>
      <h1 className="text-3xl font-bold tracking-tight wrap-anywhere">
        {name}’s {screenLabel(kind)}
      </h1>
      {items.length ? (
        <SharedTitleList
          items={items}
          kind={kind}
          ranking={ranking}
          accountId={viewer && !viewer.isGuest ? viewer.userId : null}
          listHref={`${back}/${kind}`}
          tiers={tiers}
        />
      ) : (
        <p>No rankings yet.</p>
      )}
    </div>
  );
}
