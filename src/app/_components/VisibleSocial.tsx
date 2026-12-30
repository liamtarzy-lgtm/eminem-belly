"use client";

import { useEffect, useRef } from "react";
import type { MatchupKind } from "@/lib/matchups/types";
import { track, trackUnreadReply } from "@/lib/analytics";

// Place directly inside the control or reply. Report one view per mount,
// including on the scrollable Friends page, without changing its layout.
export function VisibleSocial({ name, kind, source, replyId }: {
  kind: MatchupKind;
  source?: "friends" | "matchup" | "challenge_back" | "reshare";
} & (
  | { name: "matchup_reply_viewed" | "matchup_reply_revisited"; replyId: number }
  | { name: "matchup_offered" | "also_ranked_shown"; replyId?: never }
)) {
  const marker = useRef<HTMLSpanElement>(null);
  const seen = useRef(false);
  useEffect(() => {
    const target = marker.current?.parentElement;
    if (!target || seen.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (seen.current || document.visibilityState !== "visible" ||
          !entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5)) return;
      seen.current = true;
      observer.disconnect();
      if (name === "matchup_reply_viewed") trackUnreadReply(kind, source, replyId);
      else track(name, { kind, source });
    }, { threshold: 0.5 });
    function observe() {
      observer.disconnect();
      if (!seen.current && !document.hidden && target) observer.observe(target);
    }
    observe();
    document.addEventListener("visibilitychange", observe);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
  }, [name, kind, source, replyId]);
  return <span hidden ref={marker} />;
}
