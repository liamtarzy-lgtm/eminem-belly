"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const ITEMS = [
  { href: "/", label: "rank" },
  { href: "/list", label: "your list" },
  { href: "/friends", label: "friends" },
  { href: "/games", label: "games" },
];

export function HeaderNav() {
  const pathname = usePathname();
  return (
    <nav className="order-last flex w-full items-center gap-1 rounded-full border border-(--border) bg-(--surface) p-1 text-center text-sm md:order-none md:w-auto">
      {ITEMS.map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "flex-1 whitespace-nowrap rounded-full bg-(--accent) px-1 py-1.5 font-semibold text-white md:px-4"
                : "flex-1 whitespace-nowrap rounded-full px-1 py-1.5 text-(--muted) hover:text-foreground md:px-4"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function HeaderSignIn() {
  const pathname = usePathname();
  const params = useSearchParams();
  const from =
    pathname.startsWith("/share/") && params.has("request")
      ? `?from=${encodeURIComponent(`${pathname}?${params}`)}`
      : "";
  return (
    <Link
      href={`/sign-in${from}`}
      className="shrink-0 rounded-full border border-(--border) px-3 py-1 text-xs font-medium text-(--muted) hover:border-(--accent-soft) hover:text-foreground sm:text-sm"
    >
      sign in
    </Link>
  );
}
