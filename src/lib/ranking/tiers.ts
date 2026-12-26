const TIERS = [
  { letter: "S", below: 0.1, label: "Untouchable", color: "#facc15" },
  { letter: "A", below: 0.25, label: "Heat", color: "#fb923c" },
  { letter: "B", below: 0.5, label: "Solid", color: "#dc2626" },
  { letter: "C", below: 0.75, label: "OK", color: "#a3a3a3" },
  { letter: "D", below: 0.9, label: "Skip", color: "#525252" },
  { letter: "F", below: 1, label: "Mid", color: "#404040" },
] as const;

// The fraction ranked higher puts #1 in S and keeps ties together even at a cutoff.
export function groupByTier<T>(items: T[], displayRank: (item: T) => number) {
  const tiers = TIERS.map((tier) => ({ ...tier, items: [] as T[] }));
  for (const item of items) {
    const higher = (displayRank(item) - 1) / items.length;
    const tier = tiers.find((tier) => higher < tier.below) ?? tiers[tiers.length - 1];
    tier.items.push(item);
  }
  return tiers;
}
