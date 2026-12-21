"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { rankTitle, removeTitle } from "@/lib/screen/actions";
import { inGenre, placement } from "@/lib/screen/placement";
import {
  SCREEN_GENRES,
  screenPath,
  type ScreenKind,
  type ScreenGenre,
  type ScreenTitle,
} from "@/lib/screen/types";
import { Poster } from "./Poster";
import { TitleList } from "./TitleList";
import { TitlePicker } from "./TitlePicker";

type Props = {
  kind: ScreenKind;
  genre: ScreenGenre | null;
  list: boolean;
  accountId: string | null;
  ranking: ScreenTitle[];
  picks: ScreenTitle[];
};

export function ScreenRanker({ kind, genre, list, accountId, ranking, picks }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<ScreenTitle | null>(null);
  const [choices, setChoices] = useState<boolean[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  const items = ranking.filter((item) => inGenre(item, genre));
  const label = kind === "shows" ? "TV shows" : "movies";
  const step = target && placement(ranking, genre, target.id, choices);
  const opponent = step?.opponent;
  const listUrl = screenPath(kind, genre, true);

  function choose(item: ScreenTitle, answers: boolean[]) {
    setEditing("");
    setError("");
    setNote("");
    if (placement(ranking, genre, item.id, answers).opponent) {
      setChoices(answers);
      setTarget(item);
      if (!dialog.current?.open) dialog.current?.showModal();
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
        });
        if ("error" in result) setError(result.error);
        else setNote(`#${result.rank} · ${item.title}`);
      } catch {
        setError("Couldn’t save this pick. Please try again.");
      } finally {
        dialog.current?.close();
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
            <p className="mb-4 text-sm text-neutral-400">
              {!accountId ? (
                <>
                  <Link
                    href={`/sign-in?from=${encodeURIComponent(listUrl)}`}
                    className="font-semibold text-(--accent-soft) hover:underline"
                  >
                    Sign in
                  </Link>{" "}
                  to keep this list across devices.
                </>
              ) : (
                "Your friends can see this ranking."
              )}
            </p>
          )}
          {items.length ? (
            <TitleList
              items={items}
              edit={(item) =>
                editing === item.id ? (
                  <div className="flex flex-col gap-1 text-right text-xs font-medium">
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
          onPick={(item) => choose(item, [])}
          disabled={pending}
        />
      )}

      <dialog
        ref={dialog}
        aria-labelledby="match-title"
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        onClose={() => setTarget(null)}
        className="fixed inset-0 m-auto max-h-[94dvh] w-[calc(100%-1.25rem)] max-w-2xl rounded-2xl border border-(--border) bg-background p-3 text-foreground shadow-2xl backdrop:bg-black/85 sm:p-6"
      >
        {target && opponent && (
          <>
            <p className="text-center text-xs font-semibold tracking-wider text-(--accent-soft) uppercase">
              {pending
                ? "Saving…"
                : step.comparisons === choices.length + 1
                  ? "Final pick"
                  : `Pick ${choices.length + 1} of up to ${step.comparisons}`}
            </p>
            <h2
              id="match-title"
              className="my-3 text-center text-xl font-bold tracking-tight sm:text-3xl"
            >
              Which do you like more?
            </h2>
            <div className="relative grid grid-cols-2 gap-2 sm:gap-4">
              {[target, opponent].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={pending}
                  aria-label={`Choose ${item.title}`}
                  className="group flex min-w-0 cursor-pointer flex-col items-center rounded-xl border border-(--border) bg-(--surface) p-2 transition hover:border-(--accent) focus-visible:outline-(--accent-soft) disabled:opacity-60 sm:p-5"
                  onClick={() => choose(target, [...choices, target.id === item.id])}
                >
                  <Poster item={item} size="match" />
                  <span className="mt-3 text-sm leading-tight font-semibold wrap-anywhere sm:text-lg">
                    {item.title}
                  </span>
                  <span className="mt-1 text-xs text-neutral-400">{item.year}</span>
                </button>
              ))}
              <span
                aria-hidden
                className="pointer-events-none absolute top-[42%] left-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-(--border) bg-background text-xs font-bold text-(--accent-soft)"
              >
                VS
              </span>
            </div>
            <div className="mt-3 flex items-center justify-center gap-4 text-sm text-neutral-400">
              {choices.length > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setChoices(choices.slice(0, -1))}
                  className="p-2 hover:text-foreground"
                >
                  ← Back
                </button>
              )}
              <button
                type="button"
                disabled={pending}
                onClick={() => dialog.current?.close()}
                className="p-2 hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
