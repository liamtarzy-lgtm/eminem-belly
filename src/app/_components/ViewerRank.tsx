export function ViewerRank({ rank }: { rank?: number }) {
  if (rank === undefined) return null;
  return (
    <span className="mt-0.5 text-[11px] leading-tight font-medium whitespace-nowrap text-neutral-400 tabular-nums">
      You #{rank}
    </span>
  );
}
