"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { isScreenKind, screenGenre, screenPath } from "@/lib/screen/types";

function tabStyle(active: boolean) {
  return active ? "bg-(--accent) font-semibold text-white" : "text-(--muted) hover:text-foreground";
}

export function HeaderNav({ incoming }: { incoming: boolean }) {
  return (
    <Suspense fallback={<Navigation incoming={incoming} />}>
      <NavigationWithFilters incoming={incoming} />
    </Suspense>
  );
}

function NavigationWithFilters({ incoming }: { incoming: boolean }) {
  const params = useSearchParams();
  return (
    <Navigation incoming={incoming} genre={screenGenre(params.get("genre"))} listView={params.get("view") === "list"} />
  );
}

function Navigation({ incoming, genre = null, listView = false }: {
  incoming: boolean;
  genre?: string | null;
  listView?: boolean;
}) {
  const pathname = usePathname();
  const kind = pathname.slice(1);
  const screen = isScreenKind(kind);
  const ranking = screen ? screenPath(kind, genre) : "/";
  const list = screen ? screenPath(kind, genre, true) : "/list";
  const showingList = screen ? listView : pathname === "/list";
  const items = [
    { href: ranking, label: "rank", active: (screen || pathname === "/") && !showingList },
    { href: list, label: "your list", active: showingList },
    { href: "/friends", label: "friends", active: pathname.startsWith("/friends") },
    { href: "/games", label: "games", active: pathname.startsWith("/games") },
  ];

  return (
    <nav aria-label="Main" className="order-last flex w-full items-center gap-1 rounded-full border border-(--border) bg-(--surface) p-1 text-center text-sm md:order-none md:w-auto">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={`relative flex-1 whitespace-nowrap rounded-full px-1 py-1.5 md:px-4 ${tabStyle(item.active)}`}
        >
          {item.label}
          {item.href === "/friends" && incoming && (
            <span className={`absolute top-1 right-1 size-2 rounded-full ${item.active ? "bg-white" : "bg-(--accent-soft)"}`}>
              <span className="sr-only">, pending friend requests</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function HeaderSignIn() {
  const pathname = usePathname();
  const params = useSearchParams();
  const keepPage = isScreenKind(pathname.slice(1)) || pathname.startsWith("/share/");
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
