"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { rankingNavigation } from "@/lib/screen/navigation";
import { isScreenKind } from "@/lib/screen/types";
import { MatchupNotice, useMatchupUpdates, type UnreadMatchups } from "./MatchupUpdates";

function tabStyle(active: boolean) {
  return active ? "bg-(--accent) font-semibold text-white" : "text-(--muted) hover:text-foreground";
}

type Indicators = { incoming: boolean; unread: number };

export function HeaderNav({ incoming, accountId, replies = null }: {
  incoming: boolean;
  accountId?: string;
  replies?: UnreadMatchups | null;
}) {
  const updates = useMatchupUpdates(accountId, replies);
  const indicators = { incoming, unread: updates?.count ?? 0 };
  return (
    <>
      <Suspense fallback={<Navigation {...indicators} />}>
        <NavigationWithFilters {...indicators} />
      </Suspense>
      {updates?.latest && <MatchupNotice key={updates.latest.id} reply={updates.latest} />}
    </>
  );
}

function NavigationWithFilters(indicators: Indicators) {
  const params = useSearchParams();
  const keys = params.getAll("list");
  return (
    <Navigation
      {...indicators}
      genre={params.get("genre")}
      view={params.get("view")}
      listKey={keys.length === 1 ? keys[0] : null}
    />
  );
}

function Navigation({ incoming, unread, genre = null, view = null, listKey = null }: Indicators & {
  genre?: string | null;
  view?: string | null;
  listKey?: string | null;
}) {
  const pathname = usePathname();
  const { ranking, list, rankingActive, listActive } = rankingNavigation(pathname, genre, view, listKey);
  const items = [
    { href: ranking, label: "rank", active: rankingActive },
    { href: list, label: "your list", active: listActive },
    { href: "/friends", label: "friends", active: pathname.startsWith("/friends") },
    { href: "/games", label: "games", active: pathname.startsWith("/games") },
  ];

  return (
    <nav aria-label="Main" className="order-last flex w-full items-center gap-1 rounded-full border border-(--border) bg-(--surface) p-1 text-center text-sm md:order-none md:w-auto">
      {items.map((item) => {
        // A full navigation reads the new list cookie in both the persistent
        // header and the page. Never prefetch the selection redirect.
        const NavLink = item.href.startsWith("/list/open") ? "a" : Link;
        return (
          <NavLink
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={`relative flex-1 whitespace-nowrap rounded-full px-1 py-1.5 md:px-4 ${tabStyle(item.active)}`}
          >
            {item.label}
            {item.href === "/friends" && unread > 0 && (
              <span className="absolute -top-1.5 -right-0.5 min-w-4 rounded-full bg-(--accent) px-1 text-[10px] leading-4 font-bold text-white ring-2 ring-(--surface)">
                <span aria-hidden>{unread > 99 ? "99+" : unread}</span>
                <span className="sr-only">, {unread} unread matchup {unread === 1 ? "answer" : "answers"}</span>
              </span>
            )}
            {item.href === "/friends" && incoming && (
              <span className={`absolute top-1 left-1 size-2 rounded-full ${item.active ? "bg-white" : "bg-(--accent-soft)"}`}>
                <span className="sr-only">, pending friend requests</span>
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

export function HeaderSignIn() {
  const pathname = usePathname();
  const params = useSearchParams();
  const keepPage = pathname === "/list" || isScreenKind(pathname.slice(1)) || pathname.startsWith("/share/") ||
    pathname.startsWith("/p/") || pathname.startsWith("/u/") || pathname.startsWith("/matchup/") ||
    pathname.startsWith("/song/");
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
