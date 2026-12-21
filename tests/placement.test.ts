import { test } from "node:test";
import assert from "node:assert/strict";
import { placement } from "@/lib/screen/placement";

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
