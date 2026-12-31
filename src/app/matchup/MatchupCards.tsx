"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { track } from "@/lib/analytics";
import { Impression } from "@/app/_components/Impression";
import { rememberPick, takePick } from "./pendingPick";
import { PlayPreview } from "@/app/_components/PlayPreview";
import { SocialIcon } from "@/app/_components/SocialIcon";
import { SongImage } from "@/app/_components/SongImage";
import { Poster, SeasonCredit } from "@/app/_components/screen/Poster";
import { TrailerButton } from "@/app/_components/screen/ScreenPreview";
import { answerMatchup } from "@/lib/matchups/actions";
import type { MatchupChoice } from "@/lib/matchups/data";
import type { MatchupItem, MatchupKind } from "@/lib/matchups/types";
import type { ScreenTitle } from "@/lib/screen/types";

type Props = {
  kind: MatchupKind;
  items: [MatchupItem, MatchupItem];
  answer?: MatchupChoice | null;
  respond?: { token: string; accountId: string | null };
  children?: ReactNode;
};

export function MatchupCards({ kind, items, answer, respond, children }: Props) {
  const [pick, setPick] = useState<MatchupChoice | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const selected = answer ?? pick;
  const titles: ScreenTitle[] = items.map((item) => ({
    id: item.id, title: item.title, poster: item.image, genres: [],
    author: kind === "books" ? item.subtitle : null,
    year: kind === "shows" || kind === "movies" ? Number(item.subtitle) || null : null,
  }));

  const accountId = respond?.accountId;
  const token = respond?.token;
  useEffect(() => {
    if (!token) return;
    // An OAuth return continues the original guest visit. Count it as a
    // restored selection instead of a second recipient opening the link.
    const open = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", open);
      const draft = accountId && takePick(token);
      if (draft) {
        setPick(current => current ?? draft);
        track("matchup_pick_restored", { kind });
      } else {
        track("matchup_opened", { kind, source: accountId ? "signed_in" : "guest" });
      }
    };
    const frame = requestAnimationFrame(() => {
      document.addEventListener("visibilitychange", open);
      open();
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", open);
    };
  }, [accountId, token, kind]);

  function choose(choice: MatchupChoice) {
    if (!pick) track("matchup_picked", { kind, source: accountId ? "signed_in" : "guest" });
    setPick(choice);
  }

  function send() {
    if (!accountId || !token || !pick || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await answerMatchup(accountId, token, pick);
        if (result.error) {
          track("matchup_answer_failed", { kind, reason: "save" });
          setError(result.error);
        } else if (result.created) track("matchup_answered", { kind });
      } catch {
        track("matchup_answer_failed", { kind, reason: "request" });
        setError("Couldn’t send your answer. Check your connection and try again.");
      }
    });
  }

  return (
    <>
      <div className="relative grid grid-cols-2 gap-3 sm:gap-6">
        {items.map((item, index) => {
          const side = index === 0 ? "left" : "right";
          const chosen = selected === side;
          const card = (
            <>
              {kind === "songs" ? (
                <span aria-hidden className="block aspect-square w-full *:size-full">
                  <SongImage song={{ title: item.title, artUrl: item.image }} size="lg" />
                </span>
              ) : <Poster item={titles[index]} size="match" />}
              <span className="mt-3 text-base leading-tight font-semibold wrap-anywhere sm:text-xl">{item.title}</span>
              {item.subtitle && <span className="mt-1 text-sm wrap-anywhere text-neutral-400">{item.subtitle}</span>}
              {chosen && (
                <span className="mt-2 flex items-center gap-1 text-xs font-semibold text-(--accent-soft)">
                  <SocialIcon name="check" size={16} /> Your pick
                </span>
              )}
            </>
          );
          const style = `flex w-full flex-col items-center rounded-2xl border p-3 sm:p-5 ${chosen
            ? "border-(--accent-soft) bg-(--accent)/10 ring-1 ring-(--accent-soft)"
            : "border-(--border) bg-(--surface)"}`;
          return (
            <div key={item.id} className="relative flex min-w-0">
              {respond ? (
                <button
                  type="button"
                  aria-label={`Choose ${item.title}${item.subtitle ? ` (${item.subtitle})` : ""}`}
                  aria-pressed={chosen}
                  disabled={pending}
                  onClick={() => choose(side)}
                  className={`${style} cursor-pointer transition hover:border-(--accent-soft) focus-visible:outline-(--accent-soft) disabled:opacity-60`}
                >
                  {card}
                </button>
              ) : <div className={style}>{card}</div>}
              {kind === "songs" ? (
                <PlayPreview
                  onCard
                  songId={Number(item.id)} hasPreview={item.hasPreview} title={item.title}
                  artist={item.subtitle ?? ""} size="sm" className="absolute top-5 right-5 sm:top-7 sm:right-7"
                />
              ) : <TrailerButton kind={kind} item={titles[index]} className="top-5 right-5 sm:top-7 sm:right-7" />}
            </div>
          );
        })}
        <span aria-hidden className="pointer-events-none absolute top-[40%] left-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-(--border) bg-background text-xs font-bold text-(--accent-soft) sm:size-11">
          VS
        </span>
      </div>
      {kind === "shows" && <SeasonCredit items={titles} />}
      {respond && (
        <div className="mt-5 flex flex-col items-center gap-4">
          <button
            type="button"
            aria-pressed={pick === "tie"}
            disabled={pending}
            onClick={() => choose("tie")}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-5 text-sm font-medium hover:border-(--accent-soft) aria-pressed:border-(--accent-soft) aria-pressed:bg-(--accent)/15 aria-pressed:text-(--accent-soft)"
          >
            {pick === "tie" ? <SocialIcon name="check" size={16} /> : <span aria-hidden>⚖</span>}
            Call it a tie
          </button>
          {accountId ? (
            <button
              type="button"
              disabled={pending || !pick}
              onClick={send}
              className="flex min-h-12 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-xl bg-(--accent) font-semibold text-white hover:bg-(--accent)/85 disabled:cursor-default disabled:bg-(--surface-2) disabled:text-neutral-400"
            >
              {pending ? "Sending…" : "Send answer"} <SocialIcon name="arrow" />
            </button>
          ) : pick ? (
            <div className="w-full max-w-xs" onSubmitCapture={() => rememberPick(respond.token, pick)}>
              <Impression name="matchup_sign_in_prompt" kind={kind} source="guest" />
              <p role="status" className="mb-3 text-sm text-neutral-300">
                Review your pick after signing in, then tap Send answer.
              </p>
              {children}
            </div>
          ) : (
            <p className="text-sm text-neutral-300">Pick first, then sign in to send your answer.</p>
          )}
          {error && <p role="alert" className="text-sm text-(--accent-soft)">{error}</p>}
        </div>
      )}
    </>
  );
}
