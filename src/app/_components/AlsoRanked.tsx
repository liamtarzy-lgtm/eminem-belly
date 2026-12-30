"use client";

import { track } from "@/lib/analytics";
import { VisibleSocial } from "@/app/_components/VisibleSocial";
import type { MatchupKind } from "@/lib/matchups/types";
import Link from "next/link";
import { useId, useRef } from "react";
import type { RankedFriend } from "@/lib/friends/also-ranked";
import { FriendAvatar } from "../friends/Person";
import { SocialIcon } from "./SocialIcon";

export function AlsoRanked({ friends, label, kind }: { friends: RankedFriend[]; label: string; kind: MatchupKind }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  if (!friends.length) return null;

  const first = friends.find((friend) => friend.name?.trim()) ?? friends[0];
  const fullName = first.name?.trim();
  const firstName = fullName?.split(/\s+/)[0];
  const ambiguous = friends.some(
    (friend) => friend.id !== first.id && friend.name?.trim().split(/\s+/)[0] === firstName,
  );
  const name = (ambiguous ? fullName : firstName) || "A friend";
  const others = friends.length - 1;
  const count = `${others} other friend${others === 1 ? "" : "s"}`;

  return (
    <div className="flex w-fit max-w-full items-center gap-1 text-sm text-neutral-400">
      <VisibleSocial name="also_ranked_shown" kind={kind} />
      <Link
        href={first.href}
        onClick={() => track("also_ranked_clicked", { kind })}
        prefetch={false}
        aria-label={
          others
            ? `View ${fullName || "a friend"}’s ${label} ranking`
            : `${name} also ranked ${label}. View their list`
        }
        className="group flex min-h-8 min-w-0 items-center gap-1.5 rounded hover:text-foreground"
      >
        <FriendAvatar image={first.image} name={name} size={24} />
        <span className="truncate font-semibold text-neutral-200 underline decoration-neutral-600 underline-offset-2 group-hover:decoration-current">
          {name}
        </span>
        {!others && (
          <>
            <span className="shrink-0">also ranked</span>
            <SocialIcon name="arrow" size={15} />
          </>
        )}
      </Link>
      {others > 0 && (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`View all ${friends.length} friends who ranked ${label}`}
            onClick={() => dialog.current?.showModal()}
            className="group min-h-8 shrink-0 cursor-pointer rounded whitespace-nowrap hover:text-foreground"
          >
            and <span className="font-medium text-neutral-300 group-hover:underline">{count}</span> also ranked{" "}
            <span aria-hidden>▾</span>
          </button>
          <dialog
            ref={dialog}
            aria-labelledby={heading}
            onClick={(event) => {
              if (event.target === event.currentTarget) event.currentTarget.close();
            }}
            className="fixed inset-0 m-auto max-h-[75dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-foreground shadow-xl backdrop:bg-black/70"
          >
            <div className="p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h2 id={heading} className="text-base font-semibold wrap-anywhere">
                  Friends who ranked {label}
                </h2>
                <button
                  type="button"
                  aria-label="Close friend rankings"
                  onClick={() => dialog.current?.close()}
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-white/5 hover:bg-(--border)"
                >
                  <SocialIcon name="close" />
                </button>
              </div>
              <ul className="divide-y divide-(--border)">
                {friends.map((friend, index) => {
                  const title = friend.name?.trim() || `Friend ${index + 1}`;
                  return (
                    <li key={friend.id}>
                      <Link
                        href={friend.href}
                        onClick={() => track("also_ranked_clicked", { kind })}
                        prefetch={false}
                        onNavigate={() => dialog.current?.close()}
                        className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm hover:bg-(--surface-2)"
                      >
                        <FriendAvatar name={title} image={friend.image} />
                        <span className="flex-1 font-medium wrap-anywhere">{title}</span>
                        <SocialIcon name="arrow" size={16} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}
