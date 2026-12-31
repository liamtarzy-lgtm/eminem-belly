import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanGroups, movePlaylistTrack, placement, type Choice } from "@/lib/apple/playlist-ranking";

test("stored playlist ranks retain valid ties and drop stale or duplicate entries", () => {
  const ids = ["a", "b", "b", "c", "new"];
  for (const invalid of [null, 5, "a", {}, [false, ["removed"], "a"]]) {
    assert.deepEqual(cleanGroups(invalid, ids), []);
  }
  const stored = [["b", "gone", "a", "b"], [], null, ["a", 4], [false, ["new"], "c"]];
  assert.deepEqual(cleanGroups(stored, ids), [["b", "a"], ["c"]]);
  assert.deepEqual(cleanGroups(stored, []), []);
});

test("the first pick compares against the first other track and saves only that pair", () => {
  const ids = ["a", "a", "b", "c"];
  assert.deepEqual(placement([], ids, "a", []), { opponent: "b" });
  assert.deepEqual(placement([], ids, "c", []), { opponent: "a" });
  assert.deepEqual(placement([], ids, "a", ["target"]), { result: [["a"], ["b"]] });
  assert.deepEqual(placement([], ids, "a", ["opponent"]), { result: [["b"], ["a"]] });
  assert.deepEqual(placement([], ids, "a", ["tie"]), { result: [["b", "a"]] });
  assert.deepEqual(placement([], ["a"], "a", []), { result: [["a"]] });
  assert.deepEqual(placement([["a", "b"]], ["b"], "a", []), { result: [["b"]] });
});

test("re-ranking removes only the target and keeps earlier choices reversible", () => {
  const groups = [["a", "b", "c"], ["d", "e"], ["f"]];
  const ids = groups.flat();
  assert.deepEqual(placement(groups, ids, "b", []), { opponent: "d" });
  assert.deepEqual(placement(groups, ids, "b", ["target"]), { opponent: "a" });
  assert.deepEqual(placement(groups, ids, "b", ["opponent"]), { opponent: "f" });
  assert.deepEqual(placement(groups, ids, "b", ["tie"]), { result: [["a", "c"], ["d", "e", "b"], ["f"]] });
  assert.deepEqual(placement(groups, ids, "b", ["opponent", "target"]),
    { result: [["a", "c"], ["d", "e"], ["b"], ["f"]] });
  assert.deepEqual(groups, [["a", "b", "c"], ["d", "e"], ["f"]]);
});

test("manual playlist moves keep unranked tracks out and leave the previous order available for Undo", () => {
  const groups = [["a", "b", "c"], ["d", "e"], ["f"]];
  assert.deepEqual(movePlaylistTrack(groups, "b", 3), [["a", "c"], ["d", "e"], ["b"], ["f"]]);
  assert.deepEqual(movePlaylistTrack(groups, "f", 1), [["f"], ["a", "b", "c"], ["d", "e"]]);
  assert.deepEqual(movePlaylistTrack(groups, "c", 1), [["c"], ["a", "b"], ["d", "e"], ["f"]]);
  assert.deepEqual(movePlaylistTrack(groups, "a", 5), [["b", "c"], ["d", "e"], ["f"], ["a"]]);
  assert.equal(movePlaylistTrack(groups, "unranked", 0), groups);
  for (const index of [-1, 0.5, 1, 6, NaN]) assert.equal(movePlaylistTrack(groups, "b", index), groups);
  assert.deepEqual(groups, [["a", "b", "c"], ["d", "e"], ["f"]]);
});

test("moving to a tie across a playlist page boundary leaves the whole group together", () => {
  const first = Array.from({ length: 49 }, (_, i) => [String(i)]);
  const tie = ["49", "50", "51"];
  const groups = [...first, tie, ["52"]];
  assert.deepEqual(movePlaylistTrack(groups, "0", 49), [...first.slice(1), tie, ["0"], ["52"]]);
  assert.deepEqual(movePlaylistTrack(groups, "52", 50), [...first, ["52"], tie]);
});

test("every insertion point is reachable within the binary comparison limit", () => {
  const ids = Array.from({ length: 40 }, (_, index) => String(index));
  const groups = ids.map(id => [id]);
  for (let rank = 0; rank <= groups.length; rank++) {
    const choices: Choice[] = [];
    for (;;) {
      const step = placement(groups, [...ids, "new"], "new", choices);
      if ("result" in step) {
        assert.deepEqual(step.result, [...groups.slice(0, rank), ["new"], ...groups.slice(rank)]);
        break;
      }
      choices.push(Number(step.opponent) < rank ? "opponent" : "target");
      assert.ok(choices.length <= Math.ceil(Math.log2(groups.length + 1)));
    }
  }
});
