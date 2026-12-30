"use client";

import { track } from "@/lib/analytics";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { getUnreadMatchups } from "@/lib/matchups/data";
import { SocialIcon } from "./SocialIcon";

export type UnreadMatchups = Awaited<ReturnType<typeof getUnreadMatchups>>;

export function useMatchupUpdates(accountId: string | undefined, initial: UnreadMatchups | null) {
  const router = useRouter();
  const [poll, setPoll] = useState<{ accountId: string; initial: typeof initial; data: UnreadMatchups }>();

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    let lastCheck = 0;
    let busy = false;
    let current = initial;

    async function check() {
      if (!accountId || document.hidden || busy || Date.now() - lastCheck < 3000) return;
      lastCheck = Date.now();
      busy = true;
      try {
        const response = await fetch("/api/matchups/notifications", {
          cache: "no-store",
          signal: controller.signal,
          headers: { "X-SongRanker-Account": accountId },
        });
        if (response.status === 401) router.refresh();
        if (!response.ok) return;
        const data: UnreadMatchups = await response.json();
        if (controller.signal.aborted ||
          (data.count === current?.count && data.latest?.id === current.latest?.id)) return;
        current = data;
        setPoll({ accountId, initial, data });
        // Refresh a visible inbox or results page, leaving in-progress rankings alone.
        if (location.pathname === "/friends" || location.pathname === `/matchup/${data.latest?.token}`) {
          router.refresh();
        }
      } catch {
        // Keep the previous count until the next successful check.
      } finally {
        busy = false;
      }
    }

    const timer = window.setInterval(check, 45_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [accountId, initial, router]);

  // Revalidation after marking answers read supersedes any older poll.
  return poll && poll.accountId === accountId && poll.initial === initial ? poll.data : initial;
}

export function MatchupNotice({ reply }: { reply: NonNullable<UnreadMatchups["latest"]> }) {
  const [dismissed, setDismissed] = useState(false);
  const pathname = usePathname();
  const href = `/matchup/${reply.token}`;

  useEffect(() => {
    const timer = window.setTimeout(() => setDismissed(true), 10_000);
    return () => window.clearTimeout(timer);
  }, []);

  if (dismissed || pathname === "/friends" || pathname === href) return null;
  return (
    <div
      role="status"
      className="absolute top-full right-3 mt-2 flex w-[calc(100%-1.5rem)] max-w-sm items-center gap-2 rounded-2xl border border-(--accent)/40 bg-(--surface-2) pr-2 text-sm shadow-2xl"
    >
      <Link
        href={href}
        prefetch={false}
        onClick={() => {
          track("matchup_notice_opened", { source: "matchup" });
          setDismissed(true);
        }}
        className="min-w-0 flex-1 p-4 wrap-anywhere hover:text-(--accent-soft)"
      >
        <strong>{reply.name}</strong> answered the matchup you sent them.
        <span className="mt-1 flex items-center gap-1 font-medium text-(--accent-soft)">
          View answer <SocialIcon name="arrow" size={16} />
        </span>
      </Link>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => setDismissed(true)}
        className="rounded-full p-3 text-neutral-400 hover:text-foreground"
      >
        <SocialIcon name="close" />
      </button>
    </div>
  );
}
