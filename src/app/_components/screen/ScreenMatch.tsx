"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";
import type { FriendRanks } from "@/lib/friends/affinity";
import { GoodreadsRating } from "./Goodreads";
import { screenLabel, screenTitleLabel, type ScreenChoice, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { FriendRankHint } from "../FriendRankHint";
import { SendMatchup } from "../SendMatchup";
import { Poster, SeasonCredit } from "./Poster";
import { ScreenPreview } from "./ScreenPreview";

type Props = {
  kind: ScreenKind;
  source: "rank" | "list" | "shared";
  accountId: string | null;
  remaining?: number;
  target: ScreenTitle;
  opponent: ScreenTitle;
  current: number;
  total: number;
  pending: boolean;
  onChoose: (choice: ScreenChoice) => void;
  onBack: () => void;
  onCancel: () => void;
};

export function ScreenMatch({
  kind,
  source,
  accountId,
  remaining,
  target,
  opponent,
  current,
  total,
  pending,
  onChoose,
  onBack,
  onCancel,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<ScreenTitle | null>(null);
  const [hints, setHints] = useState<{ query: string; ranks: FriendRanks }>();
  const targetId = target.rankingId ?? target.id;
  const opponentId = opponent.rankingId ?? opponent.id;
  const query = new URLSearchParams([
    ["kind", kind], ["id", targetId], ["id", opponentId],
  ]).toString();
  const ranks = accountId && hints?.query === query ? hints.ranks : undefined;

  useEffect(() => {
    if (pending) return;
    function onExit(event: PageTransitionEvent) {
      if (!event.persisted) track("ranking_abandoned", { kind, source, reason: "exit" });
    }
    window.addEventListener("pagehide", onExit);
    return () => window.removeEventListener("pagehide", onExit);
  }, [kind, source, pending]);

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    fetch(`/api/friends/ranks?${query}`, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => (res.ok ? res.json() : {}))
      .then((ranks: FriendRanks) => {
        if (!controller.signal.aborted) setHints({ query, ranks });
      })
      .catch(() => {
        /* Optional hints must never interrupt a matchup. */
      });
    return () => controller.abort();
  }, [accountId, query]);

  useEffect(() => {
    const el = dialog.current!;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    el.showModal();
    return () => {
      el.close();
      root.style.overflow = overflow;
    };
  }, []);

  // Choosing the opponent replaces its button. Keep keyboard focus on a
  // choice when the next matchup appears, including after going back.
  useEffect(() => {
    firstChoice.current?.focus({ preventScroll: true });
  }, [target.id, opponent.id]);

  function choose(answer: ScreenChoice) {
    setPreview(null);
    onChoose(answer);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="match-title"
      onCancel={(event) => {
        event.preventDefault();
        if (pending) return;
        if (preview) setPreview(null);
        else onCancel();
      }}
      className="fixed inset-0 m-auto max-h-[94dvh] w-[calc(100%-1.25rem)] max-w-2xl overscroll-contain rounded-2xl border border-(--border) bg-background p-3 text-foreground shadow-2xl backdrop:bg-black/85 sm:p-6"
    >
      <p
        role="status"
        className="text-center text-xs font-semibold tracking-wider text-(--accent-soft) uppercase"
      >
        {remaining ? `${remaining} left · ` : ""}
        {pending ? "Saving…" : current === total
          ? remaining && remaining > 1 ? "Last pick for this spot" : "Final pick"
          : `Pick ${current} of up to ${total}`}
      </p>
      <h2 id="match-title" className="my-3 text-center text-xl font-bold tracking-tight sm:text-3xl">
        Which do you like more?
      </h2>
      {preview && <ScreenPreview key={preview.id} kind={kind} item={preview} source={source} />}
      <div className="relative grid grid-cols-2 gap-3 sm:gap-4">
        {[target, opponent].map((item) => {
          const active = preview?.id === item.id;
          const name = screenTitleLabel(item);
          return (
            <div key={item.id} className="flex min-w-0 flex-col items-center">
              <button
                ref={item.id === target.id ? firstChoice : undefined}
                type="button"
                disabled={pending}
                aria-label={item.goodreadsRating
                  ? `Choose ${name}. Your Goodreads rating was ${item.goodreadsRating} out of 5.`
                  : `Choose ${name}`}
                className="group flex w-full flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border border-(--border) bg-(--surface) p-2 transition hover:border-(--accent) focus-visible:outline-(--accent-soft) disabled:opacity-60 sm:p-4"
                onClick={() => choose(target.id === item.id)}
              >
                {!preview && <Poster item={item} size="match" />}
                <span
                  className={`text-sm leading-tight font-semibold wrap-anywhere sm:text-lg ${preview ? "" : "mt-3"}`}
                >
                  {item.title}
                </span>
                {(item.author || item.year) && <span className="mt-1 text-xs wrap-anywhere text-neutral-400">{item.author || item.year}</span>}
                <GoodreadsRating rating={item.goodreadsRating} />
              </button>
              {ranks?.[targetId]?.length || ranks?.[opponentId]?.length ? (
                <div className="flex h-8 w-full justify-center">
                  <FriendRankHint
                    kind={kind}
                    title={name}
                    scope={`All ${screenLabel(kind)}`}
                    entries={ranks[item.rankingId ?? item.id]}
                  />
                </div>
              ) : null}
              {kind !== "books" && (
                <button
                  type="button"
                  aria-label={`${active ? "Close preview for" : "Play preview for"} ${name}`}
                  aria-pressed={active}
                  disabled={pending}
                  onClick={() => setPreview(active ? null : item)}
                  className="flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-neutral-300 hover:bg-(--surface-2) hover:text-foreground aria-pressed:text-(--accent-soft)"
                >
                  <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d={active ? "M2 2h12v12H2z" : "M3 1L15 8L3 15z"} />
                  </svg>
                  {active ? "Close" : item.id.includes(":s") ? "Series preview" : "Preview"}
                </button>
              )}
            </div>
          );
        })}
        {!preview && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-[37%] left-1/2 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-(--border) bg-background text-[10px] font-bold text-(--accent-soft) sm:size-9 sm:text-xs"
          >
            VS
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2 sm:gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => choose("tie")}
          className="flex min-h-10 items-center gap-1.5 rounded-full border border-(--accent)/50 bg-(--accent)/10 px-3 text-xs font-medium text-(--accent-soft) hover:bg-(--accent)/20 disabled:opacity-60 sm:px-5 sm:text-sm"
        >
          <span aria-hidden>⚖</span> <span><span className="hidden sm:inline">Too tough — </span>call it a tie</span>
        </button>
        <SendMatchup
          accountId={accountId}
          kind={kind}
          left={{ id: target.id, title: screenTitleLabel(target) }}
          right={{ id: opponent.id, title: screenTitleLabel(opponent) }}
          disabled={pending}
        />
      </div>
      <div className="mt-2 flex items-center justify-center gap-4 text-sm text-neutral-400">
        {current > 1 && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setPreview(null);
              onBack();
            }}
            className="p-2 hover:text-foreground"
          >
            ← Back
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className="p-2 hover:text-foreground"
        >
          {remaining ? "Pause" : "Cancel"}
        </button>
      </div>
      <SeasonCredit items={[target, opponent]} />
    </dialog>
  );
}
