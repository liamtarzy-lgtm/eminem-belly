"use client";

import { useId, useRef } from "react";
import type { FanType } from "@/lib/ranking/fan-type";
import { SocialIcon } from "./SocialIcon";

export function FanTypeDetails({ artist, total, result }: { artist: string; total: number; result: FanType }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  return (
    <div className="mt-2 w-full">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="group flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-(--accent-soft)/20 bg-(--accent-soft)/5 px-3 py-2 text-left text-sm hover:border-(--accent-soft)/50"
      >
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs text-neutral-400">Your fan type</span>
          <span className="font-semibold">{result.type}</span>
        </span>
        <span className="flex items-center gap-1 text-xs font-semibold text-(--accent-soft) group-hover:underline">
          More <SocialIcon name="arrow" size={14} />
        </span>
      </button>
      <dialog
        ref={dialog}
        data-song-dialog
        aria-labelledby={heading}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-foreground shadow-xl backdrop:bg-black/70"
      >
        <div className="p-5 wrap-anywhere sm:p-6">
          <div className="mb-1 flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-(--accent-soft)">What kind of {artist} fan are you?</p>
            <button
              type="button"
              aria-label="Close fan type"
              onClick={() => dialog.current?.close()}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-white/5 hover:bg-(--border)"
            >
              <SocialIcon name="close" />
            </button>
          </div>
          <h2 id={heading} className="text-2xl font-bold tracking-tight">{result.type}</h2>
          <p className="mt-2 text-sm leading-relaxed text-neutral-300">{result.description}</p>
          <ul className="my-4 divide-y divide-(--border) rounded-xl bg-black/20 px-3">
            {result.examples.map(({ title, rank, label }, index) => (
              <li key={index} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-7 font-mono font-medium text-(--accent-soft)">#{rank}</span>
                <div>
                  <div className="font-semibold">{title}</div>
                  {label && <div className="mt-0.5 text-xs text-neutral-400">{label}</div>}
                </div>
              </li>
            ))}
          </ul>
          {result.popularity && <p className="mb-3 text-sm leading-relaxed text-neutral-300">{result.popularity}</p>}
          <p className="text-xs leading-relaxed text-neutral-400">
            Based on your {total} ranked songs. Your top picks count most. Your type can change as you rank.
          </p>
        </div>
      </dialog>
    </div>
  );
}
