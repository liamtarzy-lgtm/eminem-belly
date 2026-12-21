import { test } from "node:test";
import assert from "node:assert/strict";
import { placement, withScreenRanks } from "@/lib/screen/placement";

const titles = ["Drama", "Comedy", "Action", "Comedy", "Mystery"].map((genre, i) => ({
  id: String(i),
  title: "Title " + i,
  genres: [genre],
  poster: null,
  year: null,
}));

test("head-to-head choices find every position in logarithmic time", () => {
  for (let size = 0; size <= titles.length; size++) {
    for (let index = 0; index <= size; index++) {
      const picks: boolean[] = [];
      const step = () => placement(titles.slice(0, size), null, "new", picks);
      let next = step();
      while (next.opponent) {
        picks.push(index <= Number(next.opponent.id));
        next = step();
      }
      assert.equal(next.index, index);
      assert.equal(next.rank, index + 1);
      assert(picks.length <= Math.ceil(Math.log2(size + 1)));
    }
  }
});

test("genre filtering compares matching titles and preserves existing order on a repeat", () => {
  assert.equal(placement(titles, "Comedy", "new", []).opponent?.id, "3");
  assert.deepEqual(placement(titles, "Comedy", "new", [true, false]), { index: 3, rank: 2 });
  assert.deepEqual(placement(titles, "Comedy", "1", [true]), { index: 1, rank: 1 });
  assert.deepEqual(placement(titles, "Comedy", "3", [true]), { index: 1, rank: 1 });
  assert.deepEqual(placement(titles, "Crime", "new", []), { index: 5, rank: 1 });
  assert.throws(() => placement([], null, "new", [true]));
});

test("a tie ends the matchup immediately, including after an earlier pick", () => {
  assert.deepEqual(placement(titles, null, "new", ["tie"]), { index: 3, rank: 3, tiedWith: "2" });
  assert.deepEqual(placement(titles, null, "new", [true, "tie"]), {
    index: 2,
    rank: 2,
    tiedWith: "1",
  });
  assert.throws(() => placement(titles, null, "new", ["tie", false]));
  assert.throws(() => placement([], null, "new", ["tie"]));
});

test("one comparison covers a whole tie even when a genre hides its first and last titles", () => {
  const ranked = titles.map((item, i) => ({ ...item, tieGroup: i < 4 ? "group" : null }));
  assert.deepEqual(
    withScreenRanks(ranked).map((item) => item.rank),
    [1, 1, 1, 1, 5],
  );
  assert.deepEqual(
    withScreenRanks([ranked[1], ranked[4]]).map((item) => item.tied),
    [false, false],
  );
  assert.equal(placement(ranked, "Comedy", "new", []).opponent?.id, "1");
  assert.deepEqual(placement(ranked, "Comedy", "new", [true]), { index: 0, rank: 1 });
  assert.deepEqual(placement(ranked, "Comedy", "new", [false]), { index: 5, rank: 3 });
  assert.deepEqual(placement(ranked, "Comedy", "new", ["tie"]), { index: 4, rank: 1, tiedWith: "1" });
  assert.deepEqual(placement(ranked, "Action", "new", ["tie"]), { index: 4, rank: 1, tiedWith: "2" });
  assert.deepEqual(placement(ranked, null, "new", [true, false]), { index: 4, rank: 5 });
  // The target started in the middle of a tie with three hidden partners.
  assert.deepEqual(placement(ranked, "Action", "2", []), { index: 3, rank: 1 });
});
