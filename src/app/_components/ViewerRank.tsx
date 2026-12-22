export const rankButtonClass =
  "mt-1 inline-flex min-h-8 items-center justify-center rounded-full border border-(--accent)/40 bg-(--accent)/10 px-2.5 text-xs font-semibold whitespace-nowrap text-(--accent-soft) hover:bg-(--accent)/20 disabled:opacity-60";

export function ViewerRank({ rank }: { rank?: number }) {
  if (rank === undefined) return null;
  return (
    <span className="mt-1 text-xs leading-tight font-semibold whitespace-nowrap text-neutral-300 tabular-nums">
      You #{rank}
    </span>
  );
}
