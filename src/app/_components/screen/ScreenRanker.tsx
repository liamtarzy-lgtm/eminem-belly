"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { track } from "@/lib/analytics";
import { changeSeason, moveRankedTitle, removeTitle, rerankAllTitles } from "@/lib/screen/actions";
import type { TitlePage } from "@/lib/screen/paging";
import { anthologyFor } from "@/lib/screen/seasons";
import { inGenre } from "@/lib/screen/placement";
import {
  SCREEN_GENRES,
  screenLabel,
  screenNoun,
  screenPath,
  screenTitleLabel,
  type ScreenKind,
  type ScreenGenre,
  type ScreenListView,
  type ScreenTitle,
} from "@/lib/screen/types";
import { RerankAll } from "../RerankAll";
import { BookDuplicates, GoodreadsImport } from "./Goodreads";
import { RankingTabs } from "../ListTabs";
import { ShareLinkButton } from "../ShareLinkButton";
import { TasteCard } from "../taste/TasteCard";
import { VisibilityControl } from "../VisibilityControl";
import type { Visibility } from "@/lib/friends/visibility";
import { useScreenComparison } from "./useScreenComparison";
import { SeasonPicker } from "./SeasonPicker";
import { TitleList } from "./TitleList";
import { TitlePicker } from "./TitlePicker";
import { TitleTiers } from "./TitleTiers";

type Props = {
  children: React.ReactNode;
  kind: ScreenKind;
  genre: ScreenGenre | null;
  view: ScreenListView | null;
  accountId: string | null;
  sharePath: string | null;
  visibility: Visibility | null;
  ranking: ScreenTitle[];
  queue: ScreenTitle[];
  remaining: number;
  picks: TitlePage;
};

export function ScreenRanker({
  kind, genre, view, accountId, sharePath, visibility, ranking, queue, remaining, picks, children,
}: Props) {
  const router = useRouter();
  const [editingPending, start] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const [seasonPicker, setSeasonPicker] = useState<ScreenTitle | null>(null);
  const items = ranking.filter((item) => inGenre(item, genre));
  const label = screenLabel(kind);
  const books = kind === "books";
  const [running, setRunning] = useState(false);
  const comparison = useScreenComparison(
    { kind, genre, accountId, ranking, source: view ? "list" : "rank" },
    (item, result) => {
      if ("error" in result) {
        setRunning(false);
        setError(result.error);
      } else if (running && remaining === 1) {
        setRunning(false);
        setNote(`Finished reranking ${ranking.length + 1} ${label}`);
      } else if (accountId) {
        setNote(`${result.tied ? "Tied at " : ""}#${result.rank} · ${screenTitleLabel(item)}`);
      } else {
        setNote(`${result.tied ? "Tied" : "Ranked"} · ${screenTitleLabel(item)}`);
      }
    },
    running && remaining
      ? { next: queue[0], remaining, pause: () => setRunning(false) }
      : undefined,
  );
  const pending = editingPending || comparison.pending;
  const list = view !== null;
  const listUrl = screenPath(kind, genre, "list");
  const tiersUrl = screenPath(kind, genre, "tiers");

  function pickSeason(item: ScreenTitle, replaceId?: string) {
    setSeasonPicker(null);
    if (!replaceId) return choose(item);
    setEditing("");
    setError("");
    setNote("");
    start(async () => {
      try {
        const result = await changeSeason({
          id: replaceId,
          seasonId: item.id,
          accountId,
          expectedIds: ranking.map((row) => row.id),
          expectedTies: ranking.map((row) => row.tieGroup ?? null),
        });
        if ("error" in result) {
          track("ranking_error", { kind, source: list ? "list" : "rank", reason: "save" });
          setError(result.error);
        } else setNote(accountId ? `#${result.rank} · ${item.title}` : `Ranked · ${item.title}`);
      } catch {
        track("ranking_error", { kind, source: list ? "list" : "rank", reason: "save" });
        setError("Couldn’t update this show. Please try again.");
      }
    });
  }

  function choose(item: ScreenTitle) {
    setEditing("");
    setError("");
    setNote("");
    comparison.pick(item);
  }

  function remove(item: ScreenTitle) {
    if (
      !window.confirm(
        `Remove ${screenTitleLabel(item)} from your ${screenNoun(kind)} ranking${books ? "" : " and every genre"}?`,
      )
    )
      return;
    start(async () => {
      setError("");
      setEditing("");
      setNote("");
      try {
        const result = await removeTitle({ kind, id: item.id, accountId });
        if (result?.error) {
          track("ranking_error", { kind, source: "list", reason: "save" });
          setError(result.error);
        }
      } catch {
        track("ranking_error", { kind, source: "list", reason: "save" });
        setError("Couldn’t remove this title. Please try again.");
      }
    });
  }

  return (
    <div
      className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 sm:py-10 ${list ? "max-w-2xl" : "max-w-5xl"}`}
    >
      <header>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight min-[360px]:text-2xl sm:text-4xl">
            {list ? "Your" : "Rank"} {label}
          </h1>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {books ? (
              !remaining && <GoodreadsImport accountId={accountId} visibility={visibility?.audience ?? null} ranking={ranking} onImported={setNote} />
            ) : (
              <div className="relative">
                <select
                  aria-label="Genre"
                  value={genre ?? ""}
                  onChange={(event) =>
                    router.push(screenPath(kind, event.target.value, view), { scroll: false })
                  }
                  className="h-10 w-32 cursor-pointer appearance-none rounded-full border border-(--border) bg-(--surface) pr-6 pl-3 text-xs font-semibold hover:border-(--muted) sm:w-40 sm:pl-4 sm:text-sm"
                >
                  <option value="">All genres</option>
                  {SCREEN_GENRES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm text-neutral-400">
                  ▾
                </span>
              </div>
            )}
            {accountId && visibility && <VisibilityControl accountId={accountId} scope={kind} {...visibility} />}
          </div>
        </div>
        <p className="mt-2 text-sm text-neutral-400 sm:text-base">
          {!list && !ranking.length
            ? (books ? "Pick a favorite or import your Goodreads ratings." : "Pick a favorite to start.") +
              (accountId ? " Rank five to make a taste card." : " Rank five, then sign in to see your list and make a taste card.")
            : !list && ranking.length >= 5 && !remaining
              ? <Link href={listUrl} className="font-semibold text-(--accent-soft) hover:underline">
                  {accountId ? "Make your taste card" : "Sign in to see your list and make a taste card"} →
                </Link>
            : list
              ? books
                ? "Compare books head to head to break ties or change a rank."
                : "Filter by genre to see how your favorites stack up."
              : items.length
                ? "Pick another favorite to compare head to head."
                : "Pick a favorite to start. Then compare two at a time."}
        </p>
        {children}
      </header>

      {(list || ranking.length > 0 || pending || error) && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm">
          <p role="status" className="min-w-0 truncate font-medium">
            {pending ? "Updating…" : note || `${items.length} ranked${genre ? " in " + genre : ""}`}
          </p>
          <Link
            className="shrink-0 font-semibold text-(--accent-soft) hover:underline"
            href={list ? screenPath(kind, genre) : listUrl}
          >
            {list ? "Rank more" : "View list"} →
          </Link>
        </div>
      )}
      {books && list && !remaining && <BookDuplicates ranking={ranking} accountId={accountId} />}
      {remaining > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          disabled={pending}
          onClick={() => { setError(""); setEditing(""); setRunning(true); }}
          className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm font-medium hover:border-(--accent-soft)"
        >
          <span className="text-(--accent-soft)">Resume reranking</span>
          <span>{remaining} {remaining === 1 ? screenNoun(kind) : label} left</span>
        </button>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-(--accent-soft)">
          {error}
        </p>
      )}
      {view ? (
        <section className="mt-5">
          {accountId && !remaining && (
            <TasteCard kind={kind} count={ranking.length}
              key={JSON.stringify([accountId, kind, ranking.map(item => [item.id, item.tieGroup])])} />
          )}
          {ranking.length > 0 && accountId && sharePath && (
            <div className="mb-4 flex items-center justify-between gap-3 text-sm">
              <p className="text-neutral-400">{visibility?.audience === "public"
                ? "This list is public and can appear in search."
                : "Friends and anyone with the link can see this list."}</p>
              <ShareLinkButton
                key={sharePath}
                userId={accountId}
                listKey={kind}
                label={screenNoun(kind)}
                sharePath={view === "tiers" ? `${sharePath}?view=tiers` : sharePath}
              />
            </div>
          )}
          {ranking.length > 1 && !remaining && !pending && (
            <div className="mb-4">
              {genre ? (
                <Link href={screenPath(kind, null, view)} className="text-sm font-semibold text-(--accent-soft) hover:underline">
                  View all genres to rerank all {label} →
                </Link>
              ) : (
                <RerankAll
                  label={label}
                  hasRatings={books && ranking.some((book) => book.goodreadsRating)}
                  count={ranking.length}
                  onConfirm={async () => {
                    try {
                      const result = await rerankAllTitles({
                        kind, accountId,
                        expectedIds: ranking.map((row) => row.id),
                        expectedTies: ranking.map((row) => row.tieGroup ?? null),
                      });
                      if (result?.error) throw new Error(result.error);
                    } catch (error) {
                      track("ranking_error", { kind, source: "list", reason: "save" });
                      throw error;
                    }
                    setNote("");
                    setError("");
                    setEditing("");
                    setRunning(true);
                  }}
                />
              )}
            </div>
          )}
          <div className="mb-4">
            <RankingTabs active={view} listHref={listUrl} tiersHref={tiersUrl} />
          </div>
          {items.length && view === "tiers" ? (
            <TitleTiers items={items} kind={kind} />
          ) : items.length ? (
            <TitleList
              kind={kind}
              items={items}
              onMove={accountId && !genre && !pending && !running && !remaining ? (id, toIndex) => {
                setEditing("");
                setNote("");
                setError("");
                return moveRankedTitle({
                  kind, accountId, id, toIndex,
                  expectedIds: ranking.map((row) => row.id),
                  expectedTies: ranking.map((row) => row.tieGroup ?? null),
                });
              } : undefined}
              edit={(item) =>
                editing === item.id ? (
                  <div className="flex flex-col gap-1 text-right text-xs font-medium">
                    {kind === "shows" && anthologyFor(item.id) && (
                      <button
                        type="button"
                        className="p-1 whitespace-nowrap hover:underline"
                        onClick={() => setSeasonPicker(item)}
                      >
                        {item.id.includes(":s") ? "Change season" : "Pick a season"}
                      </button>
                    )}
                    {items.length > 1 && (
                      <button
                        type="button"
                        className="p-1 hover:underline"
                        onClick={() => choose(item)}
                      >
                        Re-rank
                      </button>
                    )}
                    <button
                      type="button"
                      className="p-1 text-(--accent-soft) hover:underline"
                      onClick={() => remove(item)}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      className="p-1 text-neutral-400 hover:underline"
                      onClick={() => setEditing("")}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Edit ${screenTitleLabel(item)}`}
                    onClick={() => setEditing(item.id)}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-neutral-400 hover:bg-(--surface-2) hover:text-foreground"
                  >
                    •••
                  </button>
                )
              }
            />
          ) : (
            <div className="rounded-xl border border-dashed border-(--border) bg-(--surface) p-8 text-center text-sm text-neutral-400">
              <p>
                No {genre ? genre + " " : ""}
                {label} ranked yet.
              </p>
              <Link
                className="mt-3 inline-block font-semibold text-(--accent-soft)"
                href={screenPath(kind, genre)}
              >
                Pick a favorite →
              </Link>
            </div>
          )}
        </section>
      ) : (
        <TitlePicker
          kind={kind}
          genre={genre}
          picks={picks}
          showRanks={!!accountId}
          ranking={ranking}
          queue={queue}
          onPick={(item) =>
            kind === "shows" && anthologyFor(item.id) ? setSeasonPicker(item) : choose(item)
          }
          disabled={pending}
        />
      )}

      {seasonPicker && (
        <SeasonPicker
          item={seasonPicker}
          ranking={ranking}
          queue={queue}
          edit={list}
          showRanks={!!accountId}
          onPick={pickSeason}
          onCancel={() => setSeasonPicker(null)}
        />
      )}
      {comparison.match}
    </div>
  );
}
