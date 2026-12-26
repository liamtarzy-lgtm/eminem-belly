import { groupByTier } from "@/lib/ranking/tiers";

export const MIN_TIER_ITEMS = 3;

export function TierGrid<T>({
  items,
  label,
  displayRank,
  renderItem,
}: {
  items: T[];
  label: string;
  displayRank: (item: T) => number;
  renderItem: (item: T) => React.ReactNode;
}) {
  if (items.length < MIN_TIER_ITEMS) {
    return (
      <div className="rounded-xl border border-dashed border-(--border) bg-(--surface) p-8 text-center">
        <div className="text-sm text-(--muted)">
          Rank a few more {label} to see your tier list.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {groupByTier(items, displayRank).map((tier) => (
        <div
          key={tier.letter}
          className="flex overflow-hidden rounded-xl border border-(--border) bg-(--surface)"
        >
          <div
            className="flex min-w-[64px] flex-col items-center justify-center px-2 py-3 sm:min-w-[88px]"
            style={{ backgroundColor: tier.color, color: "#0a0a0a" }}
          >
            <div className="text-3xl font-black leading-none sm:text-4xl">
              {tier.letter}
            </div>
            <div className="mt-0.5 text-[9px] font-bold uppercase tracking-widest sm:text-[10px]">
              {tier.label}
            </div>
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-2 p-2 sm:gap-3 sm:p-3">
            {tier.items.length === 0 ? (
              <div className="px-2 text-xs text-(--muted)">
                no {label} in this tier yet
              </div>
            ) : (
              tier.items.map(renderItem)
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
