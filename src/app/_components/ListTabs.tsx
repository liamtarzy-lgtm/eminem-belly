import Link from "next/link";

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
  return (
    <div className="flex items-center gap-1 self-start rounded-full border border-(--border) bg-(--surface) p-1 text-sm">
      {TABS.filter((t) => showAlbums || t.view !== "albums").map((tab) => {
        const isActive = tab.view === active;
        return (
          <Link
            key={tab.view}
            href={tab.href}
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
    </div>
  );
}
