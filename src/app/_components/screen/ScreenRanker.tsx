"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changeSeason, rankTitle, removeTitle } from "@/lib/screen/actions";
import { anthologyFor } from "@/lib/screen/seasons";
import { inGenre, placement } from "@/lib/screen/placement";
import {
  SCREEN_GENRES,
  screenPath,
  type ScreenChoice,
  type ScreenKind,
  type ScreenGenre,
  type ScreenTitle,
} from "@/lib/screen/types";
import { ShareLinkButton } from "../ShareLinkButton";
import { ScreenMatch } from "./ScreenMatch";
import { SeasonPicker } from "./SeasonPicker";
import { TitleList } from "./TitleList";
import { TitlePicker } from "./TitlePicker";

type Props = {
  kind: ScreenKind;
  genre: ScreenGenre | null;
  list: boolean;
  accountId: string | null;
  sharePath: string | null;
  ranking: ScreenTitle[];
  picks: ScreenTitle[];
};

export function ScreenRanker({ kind, genre, list, accountId, sharePath, ranking, picks }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<ScreenTitle | null>(null);
  const [choices, setChoices] = useState<ScreenChoice[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const [seasonPicker, setSeasonPicker] = useState<ScreenTitle | null>(null);
  const items = ranking.filter((item) => inGenre(item, genre));
  const label = kind === "shows" ? "TV shows" : "movies";
  const step = target && placement(ranking, genre, target.id, choices);
  const opponent = step?.opponent;
  const listUrl = screenPath(kind, genre, true);

  function pickSeason(item: ScreenTitle, replaceId?: string) {
    setSeasonPicker(null);
    if (!replaceId) return choose(item, []);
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
        if ("error" in result) setError(result.error);
        else setNote(`#${result.rank} · ${item.title}`);
      } catch {
        setError("Couldn’t update this show. Please try again.");
      }
    });
  }

  function choose(item: ScreenTitle, answers: ScreenChoice[]) {
    setEditing("");
    setError("");
    setNote("");
    if (placement(ranking, genre, item.id, answers).opponent) {
      setChoices(answers);
      setTarget(item);
      return;
    }
    start(async () => {
      try {
        const result = await rankTitle({
          kind,
          accountId,
          id: item.id,
          genre,
          choices: answers,
          expectedIds: ranking.map((title) => title.id),
          expectedTies: ranking.map((title) => title.tieGroup ?? null),
        });
        if ("error" in result) setError(result.error);
        else setNote(`${result.tied ? "Tied at " : ""}#${result.rank} · ${item.title}`);
      } catch {
        setError("Couldn’t save this pick. Please try again.");
      } finally {
        setTarget(null);
      }
    });
  }

  function remove(item: ScreenTitle) {
    if (
      !window.confirm(
        `Remove ${item.title} from your ${kind === "shows" ? "TV" : "movie"} ranking and every genre?`,
      )
    )
      return;
    start(async () => {
      setError("");
      setEditing("");
      setNote("");
      try {
        const result = await removeTitle({ kind, id: item.id, accountId });
        if (result?.error) setError(result.error);
      } catch {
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
          <div className="relative">
            <select
              aria-label="Genre"
              value={genre ?? ""}
              onChange={(event) =>
                router.push(screenPath(kind, event.target.value, list), { scroll: false })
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
        </div>
        <p className="mt-2 text-sm text-neutral-400 sm:text-base">
          {list
            ? "Filter by genre to see how your favorites stack up."
            : items.length
              ? "Pick another favorite to compare head to head."
              : "Pick a favorite to start. Then compare two at a time."}
        </p>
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
      {error && (
        <p role="alert" className="mt-3 text-sm text-(--accent-soft)">
          {error}
        </p>
      )}
      {list ? (
        <section className="mt-5">
          {ranking.length > 0 && (
            <div className="mb-4 flex items-center justify-between gap-3 text-sm">
              {accountId && sharePath ? (
                <>
                  <p className="text-neutral-400">Your friends can see this ranking.</p>
                  <ShareLinkButton
                    key={sharePath}
                    userId={accountId}
                    listKey={kind}
                    label={kind === "shows" ? "TV show" : "movie"}
                    sharePath={sharePath}
                  />
                </>
              ) : (
                <p className="text-neutral-400">
                  <Link
                    href={`/sign-in?from=${encodeURIComponent(listUrl)}`}
                    className="font-semibold text-(--accent-soft) hover:underline"
                  >
                    Sign in
                  </Link>{" "}
                  to share this list or send a friend invite.
                </p>
              )}
            </div>
          )}
          {items.length ? (
            <TitleList
              items={items}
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
                        onClick={() => choose(item, [])}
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
                    aria-label={`Edit ${item.title}`}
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
          ranking={ranking}
          onPick={(item) =>
            kind === "shows" && anthologyFor(item.id) ? setSeasonPicker(item) : choose(item, [])
          }
          disabled={pending}
        />
      )}

      {seasonPicker && (
        <SeasonPicker
          item={seasonPicker}
          ranking={ranking}
          edit={list}
          onPick={pickSeason}
          onCancel={() => setSeasonPicker(null)}
        />
      )}
      {target && opponent && (
        <ScreenMatch
          kind={kind}
          signedIn={!!accountId}
          target={target}
          opponent={opponent}
          current={choices.length + 1}
          total={step.comparisons}
          pending={pending}
          onChoose={(answer) => choose(target, [...choices, answer])}
          onBack={() => setChoices(choices.slice(0, -1))}
          onCancel={() => setTarget(null)}
        />
      )}
    </div>
  );
}
