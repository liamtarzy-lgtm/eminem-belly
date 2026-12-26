import assert from "node:assert/strict";
import { test } from "node:test";
import { groupByTier } from "@/lib/ranking/tiers";
import { withScreenRanks } from "@/lib/screen/placement";

test("song and screen tiers use the same percentile cutoffs", () => {
  const ranks = Array.from({ length: 20 }, (_, i) => i + 1);
  const tiers = groupByTier(ranks, (rank) => rank);
  assert.deepEqual(
    tiers.map(({ letter, items }) => [letter, items[0], items.at(-1)]),
    [["S", 1, 2], ["A", 3, 5], ["B", 6, 10], ["C", 11, 15], ["D", 16, 18], ["F", 19, 20]],
  );
});

test("a tie spanning a cutoff stays together and a genre filter recalculates the tiers", () => {
  const titles = ["Drama", "Comedy", "Comedy", "Comedy"].map((genre, i) => ({
    id: String(i), title: "Movie " + i, genres: [genre], poster: null, year: null,
    tieGroup: i < 2 ? "tie" : null,
  }));
  function tiersFor(items: typeof titles) {
    return groupByTier(withScreenRanks(items), (item) => item.rank)
      .map((tier) => tier.items.map((item) => item.id));
  }
  assert.deepEqual(tiersFor(titles), [["0", "1"], [], [], ["2"], ["3"], []]);
  assert.deepEqual(tiersFor(titles.slice(1)), [["1"], [], ["2"], ["3"], [], []]);
});
