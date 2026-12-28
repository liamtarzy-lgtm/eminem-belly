"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { isScreenKind, screenListView, screenPath } from "@/lib/screen/types";

const labelStyle =
  "min-w-16 shrink-0 text-[10px] font-semibold uppercase tracking-[0.18em] text-(--muted) sm:min-w-0";

export function ListBar({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const kind = pathname.slice(1);
  const songs = pathname === "/" || pathname === "/list";
  const games = pathname.startsWith("/games");
  const showCategories = songs || isScreenKind(kind);
  const artist = (songs || games) && children;
  if (!showCategories && !artist) return null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-1.5 px-4 pb-2.5 sm:flex-row sm:items-center sm:gap-5 sm:px-6">
      {showCategories && (
        <div className="flex shrink-0 items-center gap-2">
          <span className={`${labelStyle} max-[365px]:hidden`}>Ranking</span>
          <Suspense fallback={null}>
            <Categories kind={kind} />
          </Suspense>
        </div>
      )}
      {artist && (
        <div className="relative flex min-w-0 items-center gap-2 sm:flex-1">
          <span className={labelStyle}>{games ? "Games for" : "List for"}</span>
          {artist}
        </div>
      )}
    </div>
  );
}

// Keep the current mode when switching categories. The selected category
// stays put so choosing it again can't clear a genre or a music list tab.
function Categories({ kind }: { kind: string }) {
  const params = useSearchParams();
  const screen = isScreenKind(kind);
  const view = screenListView(params.get("view"));
  const list = screen ? view : kind === "list" ? view ?? "list" : null;
  const items = [
    { label: "Songs", active: !screen, href: list === "tiers" ? "/list?view=tiers" : list ? "/list" : "/" },
    { label: "TV shows", active: kind === "shows", href: screenPath("shows", null, list) },
    { label: "Movies", active: kind === "movies", href: screenPath("movies", null, list) },
    { label: "Books", active: kind === "books", href: screenPath("books", null, list) },
  ];

  return (
    <nav
      aria-label="Ranking category"
      className="flex items-center rounded-full border border-(--border) bg-(--surface) p-0.5 text-xs font-medium whitespace-nowrap sm:text-sm"
    >
      {items.map(({ label, href, active }) =>
        active ? (
          <span
            key={label}
            aria-current="true"
            className="rounded-full bg-neutral-700 px-2 py-2 font-semibold text-white sm:px-3 sm:py-1"
          >
            {label}
          </span>
        ) : (
          <Link
            key={label}
            href={href}
            prefetch={false}
            className="rounded-full px-2 py-2 text-neutral-400 hover:bg-(--surface-2) hover:text-foreground sm:px-3 sm:py-1"
          >
            {label}
          </Link>
        ),
      )}
    </nav>
  );
}
