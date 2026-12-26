import Link from "next/link";
import type { ScreenListView } from "@/lib/screen/types";

const TABS = [
  { view: "songs", label: "Songs", href: "/list" },
  { view: "albums", label: "Albums", href: "/list?view=albums" },
  { view: "tiers", label: "Tiers", href: "/list?view=tiers" },
  { view: "saved", label: "Saved", href: "/list?view=saved" },
] as const;

export function ListTabs({
  active,
  showAlbums = true,
}: {
  active: "albums" | "songs" | "tiers" | "saved";
  showAlbums?: boolean;
}) {
  return <Tabs active={active} tabs={TABS.filter((t) => showAlbums || t.view !== "albums")} />;
}

export function RankingTabs({
  active,
  listHref,
  tiersHref,
}: {
  active: ScreenListView;
  listHref: string;
  tiersHref: string;
}) {
  return (
    <Tabs
      active={active}
      tabs={[
        { view: "list", label: "Ranking", href: listHref },
        { view: "tiers", label: "Tiers", href: tiersHref },
      ]}
    />
  );
}

function Tabs({
  active,
  tabs,
}: {
  active: string;
  tabs: { view: string; label: string; href: string }[];
}) {
  return (
    <nav aria-label="List view" className="flex w-fit items-center gap-1 self-start rounded-full border border-(--border) bg-(--surface) p-1 text-sm">
      {tabs.map((tab) => {
        const isActive = tab.view === active;
        return (
          <Link
            key={tab.view}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={
              isActive
                ? "rounded-full bg-(--accent) px-2.5 py-1.5 font-semibold text-white sm:px-4"
                : "rounded-full px-2.5 py-1.5 text-(--muted) hover:text-foreground sm:px-4"
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
