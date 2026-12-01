"use client";

import { usePathname } from "next/navigation";

// The strip under the header that says which list you're on. Its wording
// follows the page — "ranking Eminem", "list for Eminem", "games for
// Eminem" — and it stays out of the way on pages that aren't about your
// own list (someone's shared ranking, artist pages, sign-in).
export function ListBar({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const label =
    pathname === "/"
      ? "ranking"
      : pathname.startsWith("/list")
        ? "list for"
        : pathname.startsWith("/games")
          ? "games for"
          : null;
  if (!label) return null;
  return (
    <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 pb-2.5 sm:px-6">
      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-(--muted)">
        {label}
      </span>
      {children}
    </div>
  );
}
