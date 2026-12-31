# SongRanker search plan

## What success looks like

Aim for the first organic result for **SongRanker**. Start by getting the homepage indexed under the right name, then measure progress to page one. Track **song ranker** separately because searchers may mean any tool that ranks songs. For generic searches, the goal is to bring people straight to a playable ranking.

| Search intent | Page to improve | First useful action |
| --- | --- | --- |
| SongRanker, songranker.com | [Homepage](https://songranker.com/) | Find an artist or start a matchup |
| Rank songs by artist, song tier list maker | [Artists A–Z](https://songranker.com/artists) and the homepage | Choose an artist |
| Rank Eminem songs, Taylor Swift song sorter | [Eminem](https://songranker.com/rank/eminem) and [Taylor Swift](https://songranker.com/rank/taylor-swift) | See real song choices, then start ranking |
| Movie ranker, TV show tier list maker | [Movies](https://songranker.com/movies) and [TV shows](https://songranker.com/shows) | Choose two titles |
| Guess the song in two seconds | [Guess the Song](https://songranker.com/games/guess-the-song) | Start the game |

## Launch baseline

On December 26, 2026, a signed-out Google search for SongRanker surfaced similarly named .us and .org sites ahead of the .com site. The .com site was absent from the first results page in that check. Use Search Console for the trend because results vary by device, location and time.

Before release, 114 of 115 sitemap URLs returned HTML. Only 13 of 109 artist pages could be reached by following internal links from the homepage. Donny Hathaway returned 404. Four more pages lacked song lists. A direct request to the www host opened a Vercel sign-in flow. The domain had a Google verification TXT record. The property's sitemap history and production account count were unavailable.

## December 30 follow-up

A Google search for `site:songranker.com` returned the homepage, artist directory and individual rankings. The homepage result still had an older title. A separate search for `SongRanker` with personalization disabled returned the .us and .org sites ahead of the .com site. This is one observation, not a measured average position. Neither connected account could inspect the domain property. Use Search Console to check branded impressions, position, the selected canonical and the crawl date when access is available.

Before this release, the public audit passed on 127 application pages, including all 119 linked artist pages. The www root and deep links redirect permanently to the apex with the path and query intact. This release adds the interactive [taste card example](https://songranker.com/taste-cards) and [Quick Play](https://songranker.com/play) to the crawl checks, internal links and sitemap. The homepage pairs the preferred name SongRanker with the domain as an alternate name. [Google site names](https://developers.google.com/search/docs/appearance/site-names)

## Today · property owner

- [x] In [Vercel Domains](https://vercel.com/liamtarzy-1518s-projects/eminem-belly/settings/domains), make sure the www host redirects permanently (308) to songranker.com. Check both the root and a deep link such as [this test URL](https://www.songranker.com/rank/eminem?ref=seo). Expect the same path and query with no login prompt. Keep preview deployments protected.
- [ ] Open the existing [Search Console property](https://search.google.com/search-console). Record the previous 28 days of clicks, impressions, CTR and average position for the exact SongRanker query, then for the spaced variant. Use the same country and device filters on each comparison. Record missing rows as unavailable.
- [ ] In **Sitemaps**, check the last read date, status and discovered pages for [sitemap.xml](https://songranker.com/sitemap.xml). Submit that URL if missing. Investigate reported errors before resubmitting. A successful fetch alone does not establish indexing. [Google's sitemap guide](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [ ] Inspect the homepage, /artists, /rank/eminem, /rank/donny-hathaway, /movies and /shows. Check the indexed URL, last crawl, Google-selected canonical and live test. Request indexing once for the most important changed pages that pass the live test. Let the sitemap cover the rest. [Google's recrawl guidance](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl)
- [ ] For a separate URL-prefix property, the app can render the verification tag from GOOGLE_SITE_VERIFICATION. Only use the token from the verified owner's account if needed. Preserve the existing DNS record.

## Week 1 · check discovery

Review the Pages report for redirects, duplicate canonicals, blocks, 404s and server errors. If Google chose another URL for the homepage, check redirects and internal links before changing page titles. For a crawled but unindexed artist page, check that its rendered HTML has the correct artist, real tracks, distinct copy and a working start button. Keep **SongRanker** consistent on the site and on official profiles. [Site names](https://developers.google.com/search/docs/appearance/site-names) and [crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) explain the relevant signals.

## Week 2 · earn useful links

Update existing team-owned bios and project listings with the canonical homepage link and the same name. For one community that welcomes shared tools, prepare a voluntary fan challenge such as “Which three Eminem songs make your top 10?” Link directly to the relevant public ranking page, with a short explanation of the head-to-head format. Obtain approval before posting. Keep account, invitation and personal share URLs out of discovery campaigns. Avoid purchased links and bulk posts.

## Weeks 3 and 4 · act on the data

- Group Search Console pages by homepage, /rank/, /artists, /movies, /shows and /games/. Separate branded queries from artist, movie and TV queries. Compare a full 28 days with the prior 28 and annotate the release date.
- If impressions are growing and clicks lag at similar positions, revise the highest-impression page's title or opening example to answer its actual query. Change one thing at a time and note the date.
- If a query has demand but no useful landing page, add a verified artist with a working catalog or improve the relevant ranking guide. Avoid duplicating the same ranking page for every synonym. Check that a first-time visitor can start ranking on mobile.
- First milestones are the correct homepage indexed, all published pages reachable, zero broken sitemap URLs, then sustained branded impressions and clicks. Treat first place as a target. [Google's SEO guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) recommends allowing several weeks to assess impact.

| Period ending | Query or page group | Clicks | Impressions | CTR | Avg. position | Indexed pages | Action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pre-release | Exact SongRanker | — | — | — | — | — | Property owner to export baseline |
| Day 28 | Exact SongRanker | — | — | — | — | — | Compare with baseline |

## Repeatable checks

Run `node scripts/check-search.mjs` for the public site or `node scripts/check-search.mjs --local` for a production build served at 127.0.0.1 on port 3182. Both expect canonical URLs on songranker.com. The check reads only public HTML, robots.txt and sitemap.xml. It checks links from home, titles, descriptions, headings, metadata and song entries. It cannot measure Google rankings or tell whether Google indexed a page.

After publishing new or changed public pages, run `node scripts/indexnow.mjs` (whole sitemap) or pass specific URLs. It notifies Bing and other IndexNow engines. Google ignores IndexNow, so use Search Console for Google.

Before adding featured artists in `src/lib/featured-artists.ts`, verify their catalog ID, name and primary songs. The directory also includes artists with rankings. A changing chart can influence homepage order without invalidating published URLs.
