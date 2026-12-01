"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { searchArtistsAction, selectArtist } from "@/lib/ranking/actions";

type ArtistHit = { id: number; name: string; picture: string | null; fans: number };

function fmtFans(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K fans`;
  return n > 0 ? `${n} fans` : "";
}

/** Search any artist and jump straight into ranking them. */
export function ArtistSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ArtistHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        setHits(await searchArtistsAction(q));
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(id);
  }, [query]);

  const pick = (a: ArtistHit) => {
    setPicked(a.name);
    startTransition(async () => {
      await selectArtist(a.id);
      router.push("/");
      router.refresh();
    });
  };

  if (isPending && picked) {
    return (
      <div className="flex items-center justify-center gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-4 text-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-(--accent-soft) border-t-transparent" />
        Loading {picked}&apos;s songs…
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value.trim()) setHits([]);
        }}
        placeholder="Search any artist…"
        aria-label="Search for an artist to rank"
        className="w-full rounded-xl border border-(--border) bg-(--surface) px-4 py-3.5 text-base outline-none focus:border-(--accent) placeholder:text-(--muted)"
      />
      {query.trim() && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-auto rounded-xl border border-(--border) bg-(--surface) p-1 text-left shadow-2xl">
          {searching && hits.length === 0 && (
            <div className="p-3 text-center text-sm text-(--muted)">searching…</div>
          )}
          {!searching && hits.length === 0 && (
            <div className="p-3 text-center text-sm text-(--muted)">no artists found</div>
          )}
          {hits.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => pick(a)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-(--surface-2)"
            >
              {a.picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.picture} alt="" className="h-9 w-9 rounded-full object-cover" />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-(--accent) text-sm font-bold text-white">
                  {a.name.slice(0, 1)}
                </span>
              )}
              <span className="flex-1 truncate font-medium">{a.name}</span>
              <span className="shrink-0 text-xs text-(--muted)">{fmtFans(a.fans)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Dims its form's button and shows a spinner while the pick is loading. */
export function PickPending({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <span className={`relative block ${pending ? "opacity-60" : ""}`}>
      {children}
      {pending && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
        </span>
      )}
    </span>
  );
}
