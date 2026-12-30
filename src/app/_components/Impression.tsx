"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/analytics";
import type { EventFields, EventName } from "@/lib/analytics/events";

// No events during SSR, prefetch, or background-tab loads. Keys distinguish
// different lists on the same route and never become analytics parameters.
export function Impression({ name, kind, source, view, onceKey }: Pick<EventFields, "kind" | "source" | "view"> & {
  name: EventName; onceKey?: string;
}) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const key = JSON.stringify([name, kind, source, view, onceKey]);
    function show() {
      if (document.visibilityState !== "visible" || last.current === key) return;
      last.current = key;
      track(name, { kind, source, view });
    }
    show();
    document.addEventListener("visibilitychange", show);
    return () => document.removeEventListener("visibilitychange", show);
  }, [name, kind, source, view, onceKey]);
  return null;
}
