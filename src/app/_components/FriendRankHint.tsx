"use client";

import { track } from "@/lib/analytics";
import type { MatchupKind } from "@/lib/matchups/types";
import { useId, useRef } from "react";
import type { FriendRanks } from "@/lib/friends/affinity";

export function FriendRankHint({
  entries,
  kind = "songs",
  title,
  scope,
}: {
  entries?: FriendRanks[string];
  kind?: MatchupKind;
  title: string;
  scope: string;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  if (!entries?.length) return null;
  const first = entries[0];
  const name = first.name === "A friend" ? "a friend" : first.name.split(/\s+/)[0];
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          track("friend_rank_opened", { kind });
        }}
        aria-label={`Friends’ rankings for ${title}: #${first.rank} by ${first.name}${entries.length > 1 ? ` and ${entries.length - 1} more` : ""}`}
        className="inline-flex min-h-8 max-w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 text-xs text-neutral-400 hover:bg-(--surface-2) hover:text-foreground"
      >
        <span className="truncate">
          <span className="font-semibold text-neutral-300">#{first.rank}</span> by {name}
        </span>
        {entries.length > 1 && (
          <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[11px] font-medium">
            +{entries.length - 1}
          </span>
        )}
      </button>
      <dialog
        ref={dialog}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        aria-labelledby={`${id}-heading`}
        className="fixed inset-0 m-auto max-h-[75dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-5 text-left text-foreground shadow-xl backdrop:bg-black/70"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 id={`${id}-heading`} className="font-semibold wrap-anywhere">
              {title}
            </h3>
            <p className="mt-1 text-xs text-neutral-400">Friends’ rankings · {scope}</p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close friend rankings"
            className="-mt-1 grid size-8 shrink-0 place-items-center rounded-full bg-white/5 text-lg text-neutral-300"
          >
            ×
          </button>
        </div>
        <ul className="mt-4 divide-y divide-(--border)">
          {entries.map((friend, index) => (
            <li key={index} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="wrap-anywhere">{friend.name}</span>
              <span className="font-mono font-semibold text-neutral-300">#{friend.rank}</span>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
