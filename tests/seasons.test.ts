import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupTitle, searchTitles } from "@/lib/screen/catalog";
import { anthologyFor, baseScreenId, isScreenId, seasonOptions } from "@/lib/screen/seasons";

const genius = { id: "tt5673782", type: "series", name: "Genius", year: 2017, genres: ["Drama"] };

test("only known anthologies offer seasons and only verified season IDs resolve", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ meta: genius }));
  for (const id of ["tt0903747", "tt0098904", "tt0320808"]) {
    assert.equal(anthologyFor(id), undefined);
    assert.equal(await lookupTitle("shows", id + ":s1"), null);
  }
  assert.equal(await lookupTitle("movies", genius.id + ":s1"), null);
  for (const suffix of [":s0", ":s01", ":s1:s2", ":s-2", "../s1"]) {
    assert.equal(isScreenId(genius.id + suffix), false);
    assert.equal(await lookupTitle("shows", genius.id + suffix), null);
  }
  assert.equal(request.mock.callCount(), 0);
  assert.equal(await lookupTitle("shows", genius.id + ":s5"), null);
  const season = await lookupTitle("shows", genius.id + ":s1");
  assert.equal(season?.title, "Genius · Season 1 · Einstein");
  assert.equal(season?.year, 2017);
  assert.equal(baseScreenId(season!.id), genius.id);
  assert.ok(season?.poster?.includes("static.tvmaze.com/"));
  const all = seasonOptions({ ...season!, tieGroup: "old" });
  assert.equal(all.length, 5);
  assert.equal(all[0].id, genius.id);
  assert.ok(all[0].poster?.includes("/tt5673782/"));
  assert.notEqual(all[1].poster, all[2].poster);
  assert.equal(all[2].year, 2018);
  assert.equal(all[2].tieGroup, undefined);
  assert.equal(all[2].title, "Genius · Season 2 · Picasso");
});

test("season searches find one parent, including Netflix's plural Monsters", async (t) => {
  const cases = [
    ["Genius: Einstein", "Genius", "tt5673782"],
    ["Monsters season 2", "Monster", "tt13207736"],
    ["Fargo S1", "Fargo", "tt2802850"],
  ];
  for (const [term, name, id] of cases) {
    const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
      const meta = { ...genius, name, id };
      if (url.includes("/catalog/")) {
        assert.ok(url.endsWith(`search=${name}.json`));
        return Response.json({ metas: [meta] });
      }
      return Response.json({ meta });
    });
    const titles = await searchTitles("shows", term, null);
    assert.deepEqual(
      titles.map((title) => title.id),
      [id],
    );
    assert.equal(mock.mock.callCount(), 2);
    mock.mock.restore();
  }
});
