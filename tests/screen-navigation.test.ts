import assert from "node:assert/strict";
import { test } from "node:test";
import { rankingNavigation } from "@/lib/screen/navigation";
import { openMusicPath } from "@/lib/friends/links";

test("artist, all-song and legacy shares select the same list when leaving a friend's page", () => {
  for (const key of ["a:42", "all", null]) {
    const nav = rankingNavigation("/share/liam", "Drama", "tiers", key);
    const query = key ? "list=" + encodeURIComponent(key) : "";
    assert.equal(nav.list, "/list/open" + (query ? "?" + query : ""));
    assert.equal(nav.ranking, "/list/open?" + (query ? query + "&" : "") + "view=rank");
    assert.equal(nav.listActive || nav.rankingActive, false);
  }
  assert.equal(openMusicPath("a:42", "tiers"), "/list/open?list=a%3A42&view=tiers");
  assert.equal(rankingNavigation("/friends/liam/movies", null, null, "a:42").list, "/movies?view=list");
  assert.equal(rankingNavigation("/share/movies", null, null).list, "/list/open");
});

test("shared and friend rankings link to the viewer’s own unfiltered category", () => {
  for (const kind of ["movies", "shows", "books"]) {
    for (const path of [`/friends/owner/${kind}`, `/share/owner/${kind}/signature`, `/p/token/${kind}`]) {
      assert.deepEqual(rankingNavigation(path, "Drama", "tiers"), {
        ranking: `/${kind}`,
        list: `/${kind}?view=list`,
        rankingActive: false,
        listActive: false,
      });
    }
  }
});

test("personal ranking pages preserve the selected genre and highlight the current mode", () => {
  for (const kind of ["movies", "shows"]) {
    for (const view of ["list", "tiers", null]) {
      assert.deepEqual(rankingNavigation(`/${kind}`, "sci-fi", view), {
        ranking: `/${kind}?genre=Sci-Fi`,
        list: `/${kind}?view=${view ?? "list"}&genre=Sci-Fi`,
        rankingActive: view === null,
        listActive: view !== null,
      });
    }
  }
  assert.deepEqual(rankingNavigation("/movies", "invalid", "albums"), {
    ranking: "/movies",
    list: "/movies?view=list",
    rankingActive: true,
    listActive: false,
  });
});

test("song links remain the default outside the exact screen routes", () => {
  for (const path of [
    "/", "/list", "/friends", "/rank/shows", "/share/owner/movies",
    "/friends/owner/movies/extra", "/share/owner/shows/signature/extra", "/friends/owner/music",
  ]) {
    assert.deepEqual(rankingNavigation(path, "Drama", "tiers"), {
      ranking: "/",
      list: "/list",
      rankingActive: path === "/",
      listActive: path === "/list",
    });
  }
});
