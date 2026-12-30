"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { markMatchupsRead } from "@/lib/matchups/actions";

// A link preview, prefetch or background tab must not clear the sender's badge.
export function ViewedReplies({ accountId, children }: { accountId: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const unread = list.current!.querySelectorAll<HTMLElement>("[data-unread]");
    if (!unread.length || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      const ids = entries.filter((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)
        .map((entry) => Number(entry.target.getAttribute("data-unread")));
      if (ids.length && !document.hidden) {
        void markMatchupsRead(accountId, ids).catch(() => {
          // The sender can still mark these as read in Friends.
        });
      }
    }, { threshold: 0.5 });
    function observeVisible() {
      observer.disconnect();
      if (!document.hidden) unread.forEach((row) => observer.observe(row));
    }
    observeVisible();
    document.addEventListener("visibilitychange", observeVisible);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", observeVisible);
    };
  }, [accountId, children]);

  return <ul ref={list} className="mt-1 divide-y divide-(--border)">{children}</ul>;
}
