import { withScreenRanks } from "@/lib/screen/placement";
import { GoodreadsRating } from "./Goodreads";
import { screenLabel, screenTitleLabel, type ScreenKind, type ScreenTitle } from "@/lib/screen/types";
import { MIN_TIER_ITEMS, TierGrid } from "../TierGrid";
import { Poster, SeasonCredit } from "./Poster";
import { TrailerButton } from "./ScreenPreview";

export function TitleTiers({
  items,
  kind,
  viewerAction,
}: {
  items: ScreenTitle[];
  kind: ScreenKind;
  viewerAction?: (item: ScreenTitle) => React.ReactNode;
}) {
  return (
    <>
      <TierGrid
        items={withScreenRanks(items)}
        label={screenLabel(kind)}
        displayRank={(item) => item.rank}
        renderItem={(item) => (
          <div
            key={item.id}
            className="flex w-20 flex-col items-center self-start text-center text-xs leading-tight sm:w-24"
            title={screenTitleLabel(item)}
          >
            <div className="relative w-full">
              <Poster item={item} />
              <TrailerButton kind={kind} item={item} source={viewerAction ? "shared" : "list"} className="right-1 bottom-1" />
            </div>
            <div className="mt-1 line-clamp-2 wrap-anywhere">{item.title}</div>
            {(item.author || item.year) && <div className="mt-0.5 line-clamp-2 text-(--muted)">{item.author || item.year}</div>}
            <GoodreadsRating compact rating={item.goodreadsRating} />
            {viewerAction?.(item)}
          </div>
        )}
      />
      {items.length >= MIN_TIER_ITEMS && <SeasonCredit items={items} />}
    </>
  );
}
