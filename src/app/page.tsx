import type { Metadata } from "next";
import Link from "next/link";
import { preload } from "react-dom";
import {
  getOrStartNextStep,
  submitChoiceForm,
  skipOpponentForm,
  abandonAndNext,
  tooToughForm,
  undoLastAction,
  hasUndoTarget,
} from "@/lib/ranking/actions";
import { getViewer } from "@/lib/session";
import { getFriendRanks, type FriendRanks } from "@/lib/friends/affinity";
import { FriendRankHint } from "./_components/FriendRankHint";
import { FriendsWhoRanked } from "./_components/FriendsWhoRanked";
import { FanType } from "./_components/FanType";
import { getRankingCount, getSavedSongIds } from "@/lib/ranking/queries";
import { getCurrentList, getUserArtists, hasMusicList, type ListInfo } from "@/lib/lists";
import { upcomingArt } from "@/lib/ranking/candidates";
import { SongImage } from "./_components/SongImage";
import { SongActionForm } from "./_components/SongActionForm";
import { PlayPreview } from "./_components/PlayPreview";
import { SaveButton } from "./_components/SaveButton";
import { SendMatchup } from "./_components/SendMatchup";
import { SearchAddSong } from "./_components/SearchAddSong";
import { appleMusicEnabled } from "@/lib/apple/developer";
import { spotifyConfig } from "@/lib/spotify/connection";
import { Landing } from "./_components/Landing";
import { ListAvatar } from "./_components/ListAvatar";
import { VisibilityControl } from "./_components/VisibilityControl";
import { getVisibility } from "@/lib/friends/visibility";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function HomePage() {
  // New visitors pick an artist first; the first matchup follows right away.
  const viewer = await getViewer();
  if (!viewer || !(await hasMusicList(viewer.userId))) return <Landing />;
  const { userId, isGuest } = viewer;

  const [stepResult, list] = await Promise.all([
    getOrStartNextStep().then(
      (step) => ({ ok: true as const, step }),
      () => ({ ok: false as const, step: null }),
    ),
    getCurrentList(),
  ]);
  const step = stepResult.step;
  const visibility = isGuest ? null : await getVisibility(userId, list.key);
  const visibilityControl = visibility && (
    <VisibilityControl key={list.key} accountId={userId} scope={list.key} {...visibility} compact />
  );
  const search = (
    <>
      <SearchAddSong
        key={list.key}
        accountId={isGuest ? null : userId}
        appleMusic={appleMusicEnabled()}
        spotify={!isGuest && !!spotifyConfig(userId)}
        artist={list.kind === "artist"
          ? { key: list.key, name: list.label, sessionId: step?.sessionId ?? null }
          : null}
      />
      <div className="flex flex-wrap items-center justify-center gap-x-3">
        <FriendsWhoRanked list={list.key} label={list.label} />
        {!step && visibilityControl}
      </div>
    </>
  );

  if (!stepResult.ok) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <div className="text-4xl">📡</div>
        <h1 className="text-2xl font-bold tracking-tight">
          Couldn&apos;t load {list.label}&apos;s songs
        </h1>
        <p className="text-(--muted)">
          The music catalog didn&apos;t respond. Give it a few seconds and try again.
        </p>
        {list.kind === "artist" && <div className="w-full">{search}</div>}
        <Link
          href="/"
          className="rounded-lg bg-(--accent) px-5 py-2.5 font-semibold text-white hover:bg-(--accent-soft)"
        >
          Try again
        </Link>
      </div>
    );
  }
  const [canUndo, savedIds, nextArt, ranked, chipPictures, friendRanks] = await Promise.all([
    hasUndoTarget(list.key),
    getSavedSongIds(userId),
    step ? upcomingArt(userId, list, [step.target, step.opponent]) : Promise.resolve([]),
    isGuest || list.kind === "artist" ? getRankingCount(userId, list.key) : Promise.resolve(0),
    list.kind === "all"
      ? getUserArtists(userId).then((as) =>
          as.map((a) => a.pictureUrl).filter((p): p is string => !!p),
        )
      : Promise.resolve(list.artist.pictureUrl ? [list.artist.pictureUrl] : []),
    step && !isGuest
      ? getFriendRanks(userId, list.key, [String(step.target.id), String(step.opponent.id)])
          .catch((): FriendRanks => ({}))
      : Promise.resolve<FriendRanks>({}),
  ]);
  // Eager-load the next few songs' covers so the next matchup paints instantly.
  for (const url of nextArt) preload(url, { as: "image" });

  if (!step && list.kind === "all") {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
        <div className="text-5xl">🌐</div>
        <h1 className="text-3xl font-bold tracking-tight">Your All list</h1>
        <p className="text-(--muted)">
          Songs you&apos;ve ranked for any artist show up here to compare
          head-to-head. Rank some artists first, or search for any song.
        </p>
        <div className="w-full">{search}</div>
      </div>
    );
  }

  if (!step) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
        <div className="text-5xl">🏆</div>
        <h1 className="text-3xl font-bold tracking-tight">
          You&apos;ve ranked everything.
        </h1>
        <p className="text-(--muted)">
          {list.label} legend status confirmed.{" "}
          {isGuest ? "Sign in to save and see your final list." : "Check your final list."}
        </p>
        <div className="w-full">{search}</div>
        <Link
          href="/list"
          className="rounded-lg bg-(--accent) px-5 py-2.5 font-semibold text-white hover:bg-(--accent-soft)"
        >
          See your list →
        </Link>
      </div>
    );
  }

  const { sessionId, target, opponent, progress, isPair } = step;

  return (
    <div data-song-matchup className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3 pb-3 pt-2 sm:px-6 sm:pt-6 sm:pb-6">
      <div className="mb-1 sm:mb-4">{search}</div>
      <div className="mb-2 flex items-center justify-between gap-2 px-1 sm:mb-4 sm:gap-3">
        <div className="min-w-0 flex items-center gap-2.5">
          {/* On phones the header's list switcher already names the list. */}
          <ListChip list={list} pictures={chipPictures} />
          <div className={`shrink-0 text-[10px] font-semibold uppercase tracking-[0.18em] text-(--accent-soft) ${isPair ? "" : "max-sm:sr-only"}`}>
            {isPair ? "first pick" : "placing"}
          </div>
          {!isPair && (
            <div className="truncate text-sm font-semibold">{target.title}</div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-3">
          {canUndo && (
            <SongActionForm action={undoLastAction} event="ranking_undo" listKey={list.key}>
              <button
                type="submit"
                className="flex items-center gap-1 rounded-full border border-(--border) bg-(--surface) px-3 py-1 text-xs font-medium text-(--muted) hover:border-(--accent-soft) hover:text-foreground"
              >
                ← back
              </button>
            </SongActionForm>
          )}
          <ProgressBar current={progress.current} max={progress.max} />
          {visibilityControl}
        </div>
      </div>

      <div className="px-1 pb-2 text-center sm:pb-4">
        <h1 className="text-xl font-bold tracking-tight sm:text-4xl">
          {isPair ? "Which one's your #1?" : "Which one's better?"}
        </h1>
        <FanType list={list} count={ranked} />
      </div>

      <div className="relative grid flex-1 grid-cols-1 grid-rows-[auto_max-content_auto] sm:grid-cols-2 sm:grid-rows-1 sm:gap-6">
        <ChoiceCard
          listKey={list.key}
          sessionId={sessionId}
          opponentSongId={opponent.id}
          isTarget
          song={target}
          friends={friendRanks[target.id]}
          listLabel={list.label}
          isSaved={savedIds.has(target.id)}
        />
        <div className="pointer-events-none z-10 justify-self-center sm:absolute sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-(--border) bg-(--background) text-[11px] font-bold uppercase tracking-wider text-(--accent-soft) shadow-lg sm:h-12 sm:w-12 sm:text-xs">
            vs
          </div>
        </div>
        <ChoiceCard
          listKey={list.key}
          sessionId={sessionId}
          opponentSongId={opponent.id}
          isTarget={false}
          song={opponent}
          friends={friendRanks[opponent.id]}
          listLabel={list.label}
          isSaved={savedIds.has(opponent.id)}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm sm:mt-5 sm:gap-3">
        <SongActionForm action={tooToughForm} event="ranking_choice" listKey={list.key} tie>
          <input type="hidden" name="sessionId" value={sessionId} />
          <input type="hidden" name="opponentSongId" value={opponent.id} />
          <button
            type="submit"
            className="flex min-h-10 items-center gap-1.5 rounded-full border border-(--accent)/50 bg-(--accent)/10 px-3 text-xs font-medium text-(--accent-soft) transition hover:border-(--accent) hover:bg-(--accent)/20 active:scale-95 sm:px-5 sm:text-sm"
          >
            <span aria-hidden>⚖</span> <span><span className="hidden sm:inline">too tough — </span>call it a tie</span>
          </button>
        </SongActionForm>
        <SendMatchup
          accountId={isGuest ? null : userId}
          kind="songs"
          left={{ id: target.id, title: target.title, subtitle: target.primaryArtist }}
          right={{ id: opponent.id, title: opponent.title, subtitle: opponent.primaryArtist }}
        />
      </div>

      {isGuest && (
        <Link
          href="/list"
          className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-2.5 text-sm hover:border-(--accent-soft)"
        >
          <span className="text-(--muted)">
            {ranked >= 2 ? (
              <>
                <span className="font-semibold text-foreground">{ranked} songs ranked.</span>{" "}
                {ranked >= 5
                  ? "Sign in to see your list and make your taste card."
                  : "Sign in to save and see your ranking."}
              </>
            ) : (
              "Keep picking — sign in any time to save and see your ranking."
            )}
          </span>
          <span className="shrink-0 font-semibold text-(--accent-soft)">see list →</span>
        </Link>
      )}
    </div>
  );
}

function ListChip({ list, pictures }: { list: ListInfo; pictures: string[] }) {
  return (
    <span className="hidden max-w-1/2 shrink-0 items-center gap-1.5 rounded-full border border-(--border) bg-(--surface) py-0.5 pl-0.5 pr-2 text-[11px] font-semibold sm:flex">
      <ListAvatar pictures={pictures} label={list.label} collage={list.kind === "all"} size="xs" />
      <span className="truncate">{list.label}</span>
    </span>
  );
}

function ProgressBar({ current, max }: { current: number; max: number }) {
  const pct = Math.max(
    0,
    Math.min(100, ((current - 1) / Math.max(max, 1)) * 100),
  );
  return (
    <div className="flex items-center gap-2">
      <div className="text-[10px] font-medium tabular-nums text-(--muted)">
        <span className="sr-only sm:not-sr-only">comparison </span>
        {current} of ~{max}
      </div>
      <div className="hidden h-1 w-24 overflow-hidden rounded-full bg-(--surface-2) sm:block">
        <div
          className="h-full bg-(--accent) transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

type SongLike = {
  id: number;
  title: string;
  primaryArtist: string;
  album: string | null;
  artUrl: string | null;
  previewUrl: string | null;
  deezerTrackId: number | null;
};

function ChoiceCard({
  listKey,
  sessionId,
  opponentSongId,
  isTarget,
  song,
  friends,
  listLabel,
  isSaved,
}: {
  listKey: string;
  sessionId: number;
  opponentSongId: number;
  isTarget: boolean;
  song: SongLike;
  friends?: FriendRanks[string];
  listLabel: string;
  isSaved: boolean;
}) {
  // Refreshing target = abandon current insertion + start a new one with a
  // different song. Refreshing opponent = pick a different opponent in the
  // same binary-search range (the existing skip behavior).
  const refreshAction = isTarget ? abandonAndNext : skipOpponentForm;

  return (
    <div className="relative flex min-w-0">
      {/* Top-left: refresh icon — swap THIS card */}
      <SongActionForm action={refreshAction} event="ranking_skip"
        listKey={listKey} className="absolute left-3 top-3 z-10 sm:left-4 sm:top-4">
        <input type="hidden" name="sessionId" value={sessionId} />
        {!isTarget && (
          <input type="hidden" name="opponentSongId" value={opponentSongId} />
        )}
        <button
          type="submit"
          aria-label="Different song"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-white/30 bg-black/65 text-white shadow-lg backdrop-blur transition hover:scale-110 hover:bg-black/85 active:scale-95"
        >
          ↻
        </button>
      </SongActionForm>

      {/* Top-right corner cluster: play + save. Keys must be unique among
          siblings — sharing key={song.id} between two different components
          confuses React reconciliation and leaves stale DOM behind. */}
      <div className="absolute right-3 top-3 z-10 flex flex-col items-center gap-2 sm:right-4 sm:top-4">
        <PlayPreview
          key={`play-${song.id}`}
          onCard
          className="relative"
          songId={song.id}
          hasPreview={!!(song.previewUrl || song.deezerTrackId)}
          title={song.title}
          artist={song.primaryArtist}
        />
        <SaveButton
          key={`save-${song.id}`}
          songId={song.id}
          initialSaved={isSaved}
          size="sm"
        />
      </div>

      <SongActionForm action={submitChoiceForm} event="ranking_choice" listKey={listKey} className="flex min-w-0 w-full">
        <input type="hidden" name="sessionId" value={sessionId} />
        <input type="hidden" name="opponentSongId" value={opponentSongId} />
        <input
          type="hidden"
          name="targetWon"
          value={isTarget ? "true" : "false"}
        />
        <button
          type="submit"
          className={`group relative flex w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-3 text-center transition active:scale-[0.985] hover:border-(--accent) hover:bg-(--surface-2) hover:shadow-2xl hover:shadow-(--accent)/15 sm:gap-5 sm:p-8 sm:min-h-[55vh] ${friends?.length ? "pb-10 sm:pb-14" : ""}`}
        >
          <div className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-(--accent) transition-transform duration-300 group-hover:scale-x-100" />
          <SongImage song={song} size="rank" />
          <div className="flex w-full flex-col items-center gap-0.5 px-1 wrap-anywhere sm:gap-1">
            <div className="line-clamp-2 text-base font-bold leading-tight sm:text-2xl">
              {song.title}
            </div>
            <div className="line-clamp-1 text-sm text-(--muted)">
              {song.primaryArtist}
            </div>
            {song.album && (
              <div className="mt-0.5 line-clamp-1 text-[11px] text-(--muted)/80">
                {song.album}
              </div>
            )}
          </div>
        </button>
      </SongActionForm>
      {!!friends?.length && (
        <div className="absolute bottom-1 left-1/2 max-w-[90%] -translate-x-1/2 sm:bottom-3">
          <FriendRankHint entries={friends} title={song.title} scope={listLabel} />
        </div>
      )}
    </div>
  );
}
