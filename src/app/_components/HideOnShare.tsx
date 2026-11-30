"use client";

import { usePathname } from "next/navigation";

// Shared ranking pages show someone else's list — your own "ranking <artist>"
// switcher there is confusing, so hide it.
export function HideOnShare({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/share/")) return null;
  return <>{children}</>;
}
