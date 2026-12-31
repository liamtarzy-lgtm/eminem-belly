import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/session";
import {
  getActiveSession,
  getAlbumRankings,
  getRanking,
  getRankingCount,
  getSavedSongIds,
  getSavedSongs,
  getStats,
} from "@/lib/ranking/queries";
import { RankingList } from "../_components/RankingList";
import { RerankSongs } from "../_components/RerankSongs";
import { nextQueuedSong, songListVersion } from "@/lib/ranking/rerank";
import { AlbumList } from "../_components/AlbumList";
import { ListTabs } from "../_components/ListTabs";
import { StatStrip } from "../_components/StatStrip";
import { FanType } from "../_components/FanType";
import { TasteCard } from "../_components/taste/TasteCard";
import { SavedList } from "../_components/SavedList";
import { PlaylistButton } from "../_components/PlaylistButton";
import { TierList } from "../_components/TierList";
import { ShareLinkButton } from "../_components/ShareLinkButton";
import { VisibilityControl } from "../_components/VisibilityControl";
import { getVisibility } from "@/lib/friends/visibility";
import { FriendsWhoRanked } from "../_components/FriendsWhoRanked";
import { getCurrentList, hasMusicList, type ListInfo } from "@/lib/lists";
import { SignInButton } from "../_components/SignInButton";
import { Impression } from "../_components/Impression";

export const metadata: Metadata = {
  title: "Your ranking",
  robots: { index: false, follow: true },
};

type View = "albums" | "songs" | "tiers" | "saved";

export default async function ListPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [params, list] = await Promise.all([searchParams, getCurrentList()]);
  const hasAlbums = list.kind === "artist";
  const requested: View =
    params.view === "albums"
      ? "albums"
      : params.view === "tiers"
        ? "tiers"
        : params.view === "saved"
          ? "saved"
          : "songs";
  const view: View = requested === "albums" && !hasAlbums ? "songs" : requested;

  const viewer = await getViewer();
  if (!viewer || !(await hasMusicList(viewer.userId))) {
    if (!viewer || viewer.isGuest) {
      const from = view === "songs" ? "/list" : `/list?view=${view}`;
      redirect(`/sign-in?from=${encodeURIComponent(from)}`);
    }
    redirect("/");
  }
  const userId = viewer.userId;
  if (viewer.isGuest) {
    return <SaveGate count={await getRankingCount(userId, list.key)} list={list} view={view} />;
  }
  const [ranking, albumRankings, activeSession, stats, savedIds, savedSongs, queued, visibility] =
    await Promise.all([
      getRanking(userId, list.key),
      hasAlbums
        ? getAlbumRankings(userId, list.key, list.curated)
        : Promise.resolve([]),
      getActiveSession(userId, list.key),
      getStats(userId, list.key),
      getSavedSongIds(userId),
      getSavedSongs(userId),
      nextQueuedSong(userId, list.key),
      getVisibility(userId, list.key),
    ]);
  const version = songListVersion(userId, list.key, ranking, activeSession);

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-6">
      <Impression name="list_viewed" kind="songs" view={view} onceKey={list.key} />
      <Link
        href="/"
        className="flex items-center justify-between rounded-lg bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-(--accent-soft) transition"
      >
        <span>{activeSession ? "↺ resume comparison" : "rank more songs"}</span>
        <span>→</span>
      </Link>

      <header className="-mb-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 text-lg font-bold tracking-tight wrap-anywhere sm:text-2xl">
            {list.kind === "all" ? "Your all-artist ranking" : `Your ${list.label} ranking`}
          </h1>
          {view === "saved" ? (
            <span className="text-xs text-neutral-400">Saved songs are private</span>
          ) : (
            <div className="ml-auto flex items-center gap-2">
              {ranking.length > 0 && visibility.audience !== "private" && (
                <ShareLinkButton
                  key={list.key}
                  userId={userId}
                  listKey={list.key}
                  isDefault={list.kind === "artist" && list.curated}
                  label={list.kind === "all" ? "all-artist" : list.label}
                />
              )}
              <VisibilityControl key={"visibility:" + list.key} accountId={userId} scope={list.key} {...visibility} />
            </div>
          )}
        </div>
        {view !== "saved" && <FriendsWhoRanked list={list.key} label={list.label} />}
        {view !== "saved" && <FanType list={list} ranking={ranking} />}
      </header>

      {view !== "saved" && list.kind === "all" && (
        <TasteCard kind="songs" count={ranking.length} key={songListVersion(userId, list.key, ranking)} />
      )}
      <StatStrip stats={stats} />

      <ListTabs active={view} showAlbums={hasAlbums} />

      {view !== "saved" && (
        <RerankSongs
          key={userId + ":" + list.key}
          accountId={userId}
          listKey={list.key}
          scope={list.label}
          count={ranking.length}
          remaining={queued?.remaining ?? 0}
          version={version}
        />
      )}

      {view !== "albums" && (
        <PlaylistButton
          key={list.key + view}
          listKey={list.key}
          accountId={userId}
          name={`SongRanker · ${view === "saved" ? "Saved songs" : list.label}`}
          songs={view === "saved" ? savedSongs : ranking}
          saved={view === "saved"}
        />
      )}

      {view === "albums" && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-(--muted)">
              your favorite albums
            </h2>
            {albumRankings.length > 0 && (
              <span className="text-xs text-(--muted)">
                {albumRankings.length} album{albumRankings.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <AlbumList items={albumRankings} />
        </section>
      )}

      {view === "songs" && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-(--muted)">
              your ranking
            </h2>
            {ranking.length > 0 && (
              <span className="text-xs text-(--muted)">
                {ranking.length} ranked
              </span>
            )}
          </div>
          {!!activeSession?.questionsAsked && ranking.length > 1 && (
            <p className="text-sm text-neutral-400">
              <Link href="/" className="text-(--accent-soft) underline">Finish your comparison</Link> to move songs in this list.
            </p>
          )}
          <RankingList items={ranking} savedIds={savedIds} list={list} accountId={userId}
            version={activeSession?.questionsAsked ? null : version} />
        </section>
      )}

      {view === "tiers" && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-(--muted)">
              your tiers
            </h2>
          </div>
          <TierList items={ranking} />
        </section>
      )}

      {view === "saved" && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-(--muted)">
              saved for later
            </h2>
            {savedSongs.length > 0 && (
              <span className="text-xs text-(--muted)">
                {savedSongs.length} saved
              </span>
            )}
          </div>
          <SavedList items={savedSongs} accountId={userId} />
        </section>
      )}
    </div>
  );
}

// Guests can rank freely; keeping and viewing the list takes an account.
function SaveGate({ count, list, view }: { count: number; list: ListInfo; view: View }) {
  const label = list.kind === "all" ? "all-artist" : list.label;
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 py-12 text-center">
      <Impression name="list_gate_viewed" kind="songs" view={view} onceKey={list.key} />
      <div aria-hidden className="flex w-full flex-col gap-1.5 blur-[5px]">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="flex items-center gap-3 rounded-xl bg-(--surface) p-2.5">
            <div className="w-6 text-right font-mono text-sm text-(--muted)">{n}</div>
            <div className="h-10 w-10 rounded-lg bg-(--surface-2)" />
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="h-3 rounded bg-(--surface-2)" style={{ width: `${75 - n * 8}%` }} />
              <div className="h-2 w-1/4 rounded bg-(--surface-2)" />
            </div>
          </div>
        ))}
      </div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {count > 0 ? `Your ${label} ranking is waiting` : `Start your ${label} ranking`}
        </h1>
        <p className="mt-2 text-(--muted)">
          {count > 0
            ? `You've ranked ${count} song${count === 1 ? "" : "s"}. Sign in to save your list, see it in full, and share your top 10.`
            : "Rank a few songs, then sign in to save your list and see it in full."}
        </p>
      </div>
      <SignInButton next={view === "songs" ? "/list" : `/list?view=${view}`} label="Continue with Google to see it" primary />
      <Link href="/" className="text-sm text-(--muted) hover:text-foreground">
        ← keep ranking
      </Link>
    </div>
  );
}
