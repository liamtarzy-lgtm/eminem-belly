import { test } from "node:test";
import assert from "node:assert/strict";
import { readGoodreadsProfile } from "@/lib/books/goodreads-profile";

const origin = "https://www.goodreads.com";
const profile = `${origin}/user/show/42-reader?key=private#about-me`;

function tableRow(id: number, rating: number, title: string) {
  return `<tr id="review_${id}" class="bookalike review">
    <td class="field title"><a href="/book/show/${id}">${title}</a></td>
    <td class="field author"><a>Example Author</a></td>
    <td class="field avg_rating"><span class="staticStars">${'<span class="staticStar p10"></span>'.repeat(5)}</span></td>
    <td class="field rating"><span class="staticStars">${'<span class="staticStar p10"></span>'.repeat(rating)}</span></td>
    <td class="field review">Review text</td>
  </tr>`;
}

function widgetRow(id: number, stars: number, title = "Book " + id) {
  return `<div class="gr_custom_each_container_1">
    <div class="gr_custom_book_container_1">
      <a><img alt="${title}" src="https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/123l/${id}._SY75_.jpg" /></a>
    </div>
    <div class="gr_custom_rating_1"><span class=" staticStars notranslate">
      ${'<img src="https://s.gr-assets.com/images/layout/gr_flat_red_star_active.png" />'.repeat(stars)}
      ${'<img src="https://s.gr-assets.com/images/layout/gr_flat_red_star_inactive.png" />'.repeat(5 - stars)}
    </span></div>
    <div class="gr_custom_title_1"><a href="https://www.goodreads.com/review/show/${id}?utm_medium=api">${title}</a></div>
    <div class="gr_custom_author_1">by <a href="/author/show/2">Example Author</a></div>
    <div class="gr_custom_review_1">Review text</div>
  </div>`;
}

function widget(rows: string, user = 42) {
  const html = `<div class="gr_custom_container_1">
    <h2 class="gr_custom_header_1"><a href="${origin}/review/list/${user}-name?shelf=read">SongRanker</a></h2>
    ${rows}</div>`;
  const literal = JSON.stringify(html).slice(1, -1).replaceAll("'", "\\'").replaceAll("</", "<\\/");
  return new Response(`  var widget_code = '${literal}'\n  throw new Error("must never execute");`);
}

test("reject malformed and lookalike profile URLs before any network request", async () => {
  let count = 0;
  for (const value of [
    "https://goodreads.com.example.org/user/show/42",
    "file://goodreads.com/user/show/42", "https://localhost/user/show/42",
    "https://goodreads.com:8000/user/show/42", "https://name@goodreads.com/user/show/42",
    "https://goodreads.com/user/show/42/another", "https://www.goodreads.com/book/show/42",
    "https://goodreads.com/author/show/42", "https://goodreads.com/user/show/0",
    "", "bad", profile + "a".repeat(2049),
  ]) {
    const result = await readGoodreadsProfile(value, async () => { count++; return new Response(""); });
    assert.ok("error" in result, value);
  }
  assert.equal(count, 0);
});

test("paginated links stay on Goodreads, drop keys, and count only personal stars", async () => {
  const urls: string[] = [];
  const result = await readGoodreadsProfile(profile, async (request, init) => {
    assert.equal(init?.redirect, "manual");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.cache, "no-store");
    urls.push(String(request));
    const rows = urls.length === 1
      ? tableRow(1, 2, "Dune") + tableRow(2, 0, "Unrated")
      : tableRow(3, 5, "Pride &amp; Prejudice") + tableRow(4, 1, "Dune (Dune, #1)");
    return new Response(`<table id="books">${rows}</table>` +
      (urls.length === 1 ? '<a class="next_page" href="https://example.com">More</a>' : ""));
  });
  assert.deepEqual(urls, [1, 2].map(page => `${origin}/review/list/42?sort=rating&order=d&per_page=100&page=${page}`));
  assert.deepEqual(result, {
    books: [
      { title: "Pride & Prejudice", author: "Example Author", rating: 5, year: null, isbn: null },
      { title: "Dune", author: "Example Author", rating: 2, year: null, isbn: null },
    ],
    skipped: 2,
    partial: false,
  });
});

test("resolve short links and read public widget ratings as inert text", async () => {
  const urls: string[] = [];
  const result = await readGoodreadsProfile("goodreads.com/example?private=ignored", async (request) => {
    urls.push(String(request));
    if (urls.length === 1) return Response.redirect(profile, 301);
    if (urls.length === 2) return new Response("", { status: 202 });
    const unsafe = widgetRow(3, 1, "One").replace("https://i.gr-assets.com", "https://other.example.org");
    return widget(widgetRow(1, 4, "Writer's Guide &amp; More") + widgetRow(2, 0) + unsafe);
  });
  assert.equal(urls[0], origin + "/example");
  assert.equal(new URL(urls[2]).pathname, "/review/custom_widget/42.SongRanker");
  assert.equal(new URL(urls[2]).searchParams.get("show_review"), "0");
  assert.ok(urls.every(url => !url.includes("private")));
  assert.deepEqual(result, {
    books: [
      { title: "Writer's Guide & More", author: "Example Author", rating: 4, year: null, isbn: null, coverKey: "123l/1" },
      { title: "One", author: "Example Author", rating: 1, year: null, isbn: null },
    ],
    skipped: 1,
    partial: false,
  });
});

test("stop on access denials, hostile redirects and malformed or mismatched widgets", async () => {
  for (const [input, response] of [
    ["goodreads.com/name", Response.redirect("https://other.example.org/user/show/42")],
    [profile, Response.redirect(origin + "/user/sign_in")],
    [profile, new Response(null, { status: 403 })],
    [profile, new Response(null, { status: 429 })],
  ] as const) {
    let requests = 0;
    const result = await readGoodreadsProfile(input, async () => { requests++; return response; });
    assert.ok("error" in result);
    assert.equal(requests, 1);
  }
  for (const data of [
    new Response("<html>Please sign in</html>"), widget(widgetRow(1, 5), 888),
    widget(""), widget(widgetRow(1, 0)), new Response("a".repeat(3_000_001)),
  ]) {
    const result = await readGoodreadsProfile("https://m.goodreads.com/review/list/42", async (url) =>
      String(url).includes("custom_widget") ? data : new Response(null, { status: 202 }),
    );
    assert.ok("error" in result);
  }
});

test("merge overlapping large Read shelf views once and flag possible omissions", async () => {
  const widgetIds = new Set<string>();
  const result = await readGoodreadsProfile(profile, async (request) => {
    const url = new URL(String(request));
    if (url.pathname.includes("/review/list/")) return new Response(null, { status: 202 });
    widgetIds.add(url.searchParams.get("widget_id")!);
    const start = url.searchParams.get("order") === "d" ? 1 : 51;
    return widget(Array.from({ length: 100 }, (_, i) => widgetRow(start + i, 4)).join(""));
  });
  assert.equal(widgetIds.size, 2);
  assert.ok("books" in result);
  assert.equal(result.partial, true);
  assert.equal(result.books.length, 150);
  assert.equal(result.skipped, 0);
});

test("a repeated last page is never presented as the whole library", async () => {
  let requests = 0;
  const result = await readGoodreadsProfile(profile, async () => {
    requests++;
    return new Response(`<table id="books">${tableRow(1, 4, "Book")}</table><a rel="next"></a>`);
  });
  assert.equal(requests, 2);
  assert.ok("books" in result);
  assert.equal(result.partial, true);
  assert.equal(result.books.length, 1);
});
