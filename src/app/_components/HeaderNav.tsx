"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { isScreenKind, screenGenre, screenPath } from "@/lib/screen/types";

const CATEGORIES = [
  { href: "/", label: "Songs", tab: "rank" },
  { href: "/shows", label: "TV shows", tab: "shows" },
  { href: "/movies", label: "Movies", tab: "movies" },
];

function tabStyle(active: boolean) {
  return active ? "bg-(--accent) font-semibold text-white" : "text-(--muted) hover:text-foreground";
}

export function HeaderNav() {
  return (
    <Suspense fallback={<Navigation />}>
      <NavigationWithFilters />
    </Suspense>
  );
}

function NavigationWithFilters() {
  const params = useSearchParams();
  return (
    <Navigation genre={screenGenre(params.get("genre"))} listView={params.get("view") === "list"} />
  );
}

function Navigation({ genre = null, listView = false }: { genre?: string | null; listView?: boolean }) {
  const pathname = usePathname();
  const category = CATEGORIES.find((item) => item.href === pathname) ?? CATEGORIES[0];
  const kind = pathname.slice(1);
  const screen = isScreenKind(kind);
  const ranking = screen ? screenPath(kind, genre) : "/";
  const list = screen ? screenPath(kind, genre, true) : "/list";
  const showingList = screen ? listView : pathname === "/list";
  const active = pathname === category.href && !showingList;
  const items = [
    { href: list, label: "your list", active: showingList },
    { href: "/friends", label: "friends", active: pathname.startsWith("/friends") },
    { href: "/games", label: "games", active: pathname.startsWith("/games") },
  ];

  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!picker.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <nav className="order-last flex w-full items-center gap-1 rounded-full border border-(--border) bg-(--surface) p-1 text-center text-sm md:order-none md:w-auto">
      <div
        ref={picker}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            trigger.current?.focus();
          }
        }}
        className={`relative flex flex-1 items-center rounded-full ${tabStyle(active)}`}
      >
        <Link
          href={ranking}
          onClick={() => setOpen(false)}
          aria-current={active ? "page" : undefined}
          className="flex-1 rounded-l-full py-1.5 pl-2 md:pl-4"
        >
          {category.tab}
        </Link>
        <button
          type="button"
          ref={trigger}
          aria-label="Choose what to rank"
          title="Rank songs, TV shows or movies"
          aria-controls={menuId}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-white/15"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 ${open ? "rotate-180" : ""}`}>
            <path
              d="m4 6 4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
        </button>
        <ul
          id={menuId}
          hidden={!open}
          className="absolute top-full left-0 z-50 mt-2 w-40 rounded-xl border border-(--border) bg-(--surface) p-1 text-left font-medium text-foreground shadow-xl"
        >
          {CATEGORIES.map((item) => (
            <li key={item.href}>
              <Link
                href={category.href === item.href ? ranking : item.href}
                aria-current={category.href === item.href ? "true" : undefined}
                prefetch={false}
                onClick={() => setOpen(false)}
                className="flex items-center justify-between rounded-lg px-3 py-2.5 hover:bg-(--surface-2) focus-visible:bg-(--surface-2)"
              >
                {item.label}
                {category.href === item.href && (
                  <span aria-hidden className="text-(--accent-soft)">
                    ✓
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={`flex-1 whitespace-nowrap rounded-full px-1 py-1.5 md:px-4 ${tabStyle(item.active)}`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function HeaderSignIn() {
  const pathname = usePathname();
  const params = useSearchParams();
  const keepPage =
    isScreenKind(pathname.slice(1)) || (pathname.startsWith("/share/") && params.has("request"));
  const destination = pathname + (params.size ? `?${params}` : "");
  return (
    <Link
      href={keepPage ? `/sign-in?from=${encodeURIComponent(destination)}` : "/sign-in"}
      className="shrink-0 rounded-full border border-(--border) px-3 py-1 text-xs font-medium text-(--muted) hover:border-(--accent-soft) hover:text-foreground sm:text-sm"
    >
      sign in
    </Link>
  );
}
