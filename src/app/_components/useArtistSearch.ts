"use client";

import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import { searchArtistsAction } from "@/lib/ranking/actions";

// The picker and the list switcher should agree on what counts as a failed
// search. Ignore late responses for terms the visitor has already changed.
export function useArtistSearch(query: string) {
  const q = query.trim();
  const [result, setResult] = useState<{
    query: string; hits: Awaited<ReturnType<typeof searchArtistsAction>>;
  }>();
  useEffect(() => {
    if (!q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const hits = await searchArtistsAction(q).catch(() => null);
      if (cancelled) return;
      if (!hits?.length) track("search_failed", { kind: "songs", source: "search", reason: hits ? "empty" : "request" });
      setResult({ query: q, hits: hits ?? [] });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [q]);
  return result?.query === q ? { hits: result.hits, searching: false } : { hits: [], searching: !!q };
}
