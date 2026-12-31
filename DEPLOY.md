# Deploy Eminem · Belly

Stack: **Next.js on Vercel + Turso (libsql) for the database**.

Total time once you start: ~15 minutes.

---

## 1. Push your code to GitHub

You already have a repo at `https://github.com/liamtarzy-lgtm/eminem-belly`. There's a local commit waiting — just push it:

```bash
git push origin main
```

---

## 2. Create your Turso database (~3 min)

1. Go to **https://app.turso.tech/** and sign up with GitHub (free).
2. Click **"Create Database"**:
   - Name: `eminem-belly`
   - Region: pick the one closest to you (e.g. `lax` for west coast US, `iad` for east coast)
   - Plan: **Free** (more than enough)
3. Once created, click into the database. You'll see two values you need:
   - **Database URL** — looks like `libsql://eminem-belly-yourname.turso.io`
   - **Auth Token** — click **"Create Token"** (read & write, no expiration). Copy it immediately, you can't see it again.

Keep both handy.

---

## 3. Push the schema + seed the catalog into Turso (~5 min)

You'll do this **from your laptop** so the catalog populates before you deploy.

1. In your project root, create a temporary file `.env.production.local`:
   ```
   DATABASE_URL=libsql://eminem-belly-yourname.turso.io
   TURSO_AUTH_TOKEN=<paste your token>
   ```
   (Use the actual values from Turso.)

2. Push the schema to Turso:
   ```bash
   DATABASE_URL=libsql://eminem-belly-yourname.turso.io \
   TURSO_AUTH_TOKEN=<your token> \
   npm run db:push
   ```
   Type `y` when it asks to apply changes. You should see `[✓] Changes applied`.

3. Seed the song catalog into Turso (takes ~3 min — pulls from MusicBrainz + Deezer):
   ```bash
   DATABASE_URL=libsql://eminem-belly-yourname.turso.io \
   TURSO_AUTH_TOKEN=<your token> \
   npm run seed
   ```
   You should see ~550 songs inserted. (You can also enrich previews now with `npm run enrich` using the same env vars, but they auto-resolve at play time anyway, so it's optional.)

4. **Delete `.env.production.local`** — you don't want it in git, and Vercel will get those values directly.

---

## 4. Deploy to Vercel (~3 min)

1. Go to **https://vercel.com/** and sign up with GitHub.
2. Click **"Add New… → Project"**.
3. Find `eminem-belly` in your repo list, click **"Import"**.
4. **Don't deploy yet** — first add environment variables. Expand the **"Environment Variables"** section and add:

   | Name | Value |
   |---|---|
   | `AUTH_SECRET` | copy the value out of your local `.env.local` (or generate a fresh one with `openssl rand -base64 32`) |
   | `AUTH_GOOGLE_ID` | your Google client ID (same as local) |
   | `AUTH_GOOGLE_SECRET` | your Google client secret (same as local) |
   | `DATABASE_URL` | `libsql://eminem-belly-yourname.turso.io` |
   | `TURSO_AUTH_TOKEN` | the token from Turso |
   | `AUTH_TRUST_HOST` | `true` |

5. Click **"Deploy"**. Wait ~1 min.
6. Vercel will give you a URL like `https://eminem-belly-xxx.vercel.app`. **Copy it.**

---

## 5. Add the Vercel URL to Google OAuth (~2 min)

Currently Google only allows redirects to `localhost`. Add your Vercel URL:

1. Go to **https://console.cloud.google.com/apis/credentials**
2. Click your OAuth Client ID (the one named "eminem-belly local" or similar).
3. Under **Authorized redirect URIs**, click **+ Add URI** and paste:
   ```
   https://eminem-belly-xxx.vercel.app/api/auth/callback/google
   ```
   (Replace `eminem-belly-xxx.vercel.app` with whatever Vercel gave you.)
4. Click **Save**. Google warns it can take ~5 min to propagate but is usually instant.

---

## 6. Also update OAuth consent screen (one-time)

Since you set up OAuth in "Testing" mode earlier, only your test users (`liamtarzy@gmail.com`) can sign in. To let other people use it:

- **Stay in Testing mode** — add their emails to the test user list. Up to 100 users, no review needed. **Easiest if it's just for friends.**
- **Or publish the app** — APIs & Services → OAuth consent screen → **"Publish App"**. Anyone can sign in with Google. You don't need verification for "non-sensitive" scopes (which you're using). Faster than you'd think.

---

## 7. Open it

Visit your Vercel URL → sign in with Google → you should land on the auto-rank flow.

If anything breaks, check **Vercel → your project → Logs** for the error and paste it back to me.

---

## Future deploys

Before enabling TV shows or movies on an existing database, run `npx tsx scripts/migrate-screen.ts` with the target database environment. The migration adds two tables and their indexes. It never imports a catalog. With local settings, run `npx tsx --env-file=.env.local scripts/migrate-screen.ts`. Run it before publishing since guest sign-in also uses the new tables.

After creating the TV and movie tables, run `npx tsx scripts/migrate-screen-ties.ts` before deploying ties. This adds the nullable `tie_group` column without changing existing positions. Both migrations can be repeated. For local development, use `npx tsx --env-file=.env.local scripts/migrate-screen-ties.ts`. TV and movie share links use the same signing secret as authentication. Rotating `AUTH_SECRET` invalidates previously shared links.

Before deploying books or full-list reranking, run `npx tsx scripts/migrate-books.ts` after both screen migrations. It extends the title constraint, copies existing positions and ties in a transaction, and adds author, personal rating and pending title storage. It is safe to repeat. For local development, run `npx tsx --env-file=.env.local scripts/migrate-books.ts`. Fresh databases created with the current schema already have these changes.

Book search uses [Open Library](https://openlibrary.org/developers/api). Set `OPEN_LIBRARY_CONTACT` to a public contact email for identified requests. Readers can paste a public Goodreads profile or My Books URL. The server reads public ratings without credentials. It follows shelf pagination when available. When Goodreads serves only its public bookshelf widget, the importer merges up to eight views of 100 entries by review ID and warns when the preview might be incomplete. Unrated titles, reviews and notes stay out of rankings. For large or private libraries, export a [library CSV](https://www.goodreads.com/review/import). The browser reads up to 25 MB and sends only rated books, up to 5,000 works and 900 KB of parsed data per import. Reimporting refreshes stars and appends new works without moving existing ones.

Before deploying Friends or upgrading an earlier Friends installation, set `DATABASE_URL` and `TURSO_AUTH_TOKEN` for that database and run `npx tsx scripts/migrate-friends.ts`. For a local database configured in `.env.local`, run `npx tsx --env-file=.env.local scripts/migrate-friends.ts`. The migration adds the friend request table and indexes and the browser and account fields for one-use invites. It preserves existing friendships and invite links and is safe to repeat. Fresh databases created in step 3 already include these changes.

Before deploying matchup sharing to an existing database, run `npx tsx scripts/migrate-matchups.ts` with the target database environment. Locally, use `npx tsx --env-file=.env.local scripts/migrate-matchups.ts`. This adds the matchup and answer tables and indexes. It is safe to repeat. Fresh databases created in step 3 already include them.

To check sharing, sign in with one test account and use **Send matchup** on a comparison. Open the link in a separate browser session, sign in with a second account and send a pick or tie. Check the first account’s **Friends** tab for the reply. Each account can answer a link once. Replies do not modify lists or create friendships.

Once everything's wired, every `git push origin main` triggers an auto-deploy on Vercel. About 60 seconds later it's live.

To re-seed or update the catalog later, run the seed script with your Turso env vars (same as Step 3).

### Public profiles and rankings

On an existing database, apply the books and friends migrations first. **Before deploying the visibility changes or running a schema push**, run `npx tsx scripts/migrate-visibility.ts` with the target database environment. For a local database use `npx tsx --env-file=.env.local scripts/migrate-visibility.ts`. Initial table creation and the snapshot of existing accounts and lists are one transaction. A schema push alone skips the snapshot. Fresh databases created with the current schema already include the table.

Existing profiles and rankings start unlisted, retaining prior friend and share-link access. New signed-in profiles and lists start public. An unlisted profile can still have individually public lists. Guests, saved songs, pending placements and Goodreads stars stay private. A private profile hides all lists, clears its old profile link and revokes pending list invites. Publishing the profile again restores each list’s individual setting. A private list stays hidden from friends, older links, comparisons, previews and the sitemap.

Check a populated public profile at `/u/<account-id>` and a public list in a signed-out browser. Switch that list to private and confirm the old URL and preview no longer show it. Only populated public pages should appear in `/sitemap.xml`. Search engines may take time to refresh existing results.

### Fan types

Fan types unlock at 20 ranked tracks or sooner for smaller Deezer samples. The top picks carry more weight and ties share a rank. Editorial tags for Eminem, the Beatles and Dominic Fike in `src/lib/ranking/fan-styles.ts` take precedence and cost no model calls. Album, era, duration, guest and popularity insights work independently of AI.

Opening **More** on an eligible owner list with at least four ranked tracks requests a shared analysis if none is cached. Previews, crawlers, ordinary matchups and list renders never start inference. The server sends only the artist name and up to 100 public catalog rows to Vercel AI Gateway. Each row includes its position within that batch, title, album and any other lead credit. Listeners' rankings, accounts, audio and lyrics stay out of the request. SongRanker validates the returned tags, saves the corresponding recording IDs and computes the personalized result locally.

The first request creates the two cache tables if needed. To provision them ahead of time, run `node --import tsx scripts/migrate-fan-cache.ts` against the selected database. It is safe to repeat. The cache key is the Deezer artist ID and `fanCatalogVersion`. Successful batches persist across deployments, chart changes and model switches. New releases use the usual ranking signals until a future catalog refresh. Compatible versions reuse completed analyses. Failed attempts count toward the cap. A gateway identity, access, credit or rate-limit rejection pauses new calls for one hour across artists (reserved artist ID 0), with no scheduled retries. Other failures defer that artist for 24 hours. An interrupted worker's lease expires after two minutes.

Production uses Vercel OIDC. Local and preview runs require an explicit server-only `AI_GATEWAY_API_KEY` to enable calls. The default `FAN_ANALYSIS_MODEL` is `meta/muse-ember`. Options also include `meta/muse-spark-open`, `meta/muse-spark-1.3` and `meta/muse-ember-1.1`. Check model eligibility and rates in the project’s AI Gateway before switching. The default `FAN_ANALYSIS_DAILY_LIMIT` is 20 attempts per UTC day across the database, including failures. Set it to 0 to stop new calls while continuing to serve cached results. Each request caps the catalog rows at 8,500 bytes and the response at 2,400 tokens. The limit counts attempts, not dollars.

## Social activity and taste cards

The overall profile card uses at least two visible categories. It compares top placements in movies, TV, books, All songs and up to five of the most-ranked artists. Music contributes as a single category. Private and unlisted controls apply before scoring. An owner can preview and share a flattened image, with a warning if their view includes nonpublic lists. The calculation runs locally on the server using catalog metadata, editorial themes, existing validated labels and local predictions. Profile visits never create cache tables or start model calls. No additional migration or credentials are needed.

The public `/taste-cards` walkthrough uses fixed example favorites and the same scorer. It reads no ranking data for its examples. Changing the demo movie has no effect on saved preferences.

See [Social analytics](docs/analytics.md) for GA4 settings and the admin-only report. Build with `NEXT_PUBLIC_GA_ID` to collect analytics. Card generation works independently of that setting.

A signed-in owner can request a movie, TV or book card after five placements. The server reads the current ranking and scores the top five locally, giving equal weight within a tie and including ties across the cutoff. A card preview can trigger one AI Gateway request for uncached catalog entries. The request contains up to ten titles and their years or authors in catalog ID order. The user’s identity, list order and Goodreads ratings stay out of the request. Uncatalogued imports use local signals only.

The first configured request creates `screen_taste_cache` and `screen_taste_usage` if necessary. Only validated labels are cached per public work. The service uses the existing fan model and credentials. It allows up to five attempts across all three categories per database per UTC day, also counted against `FAN_ANALYSIS_DAILY_LIMIT`. The output limit is 600 tokens per request. Set the shared daily limit to 0 to stop new inference. When the gateway is unavailable, a local nearest-neighbor model matches genres, titles and authors to a small labeled collection. Low-confidence cases use catalog rules. Open **How this was made** below a card to check the source and any service limitation. Music cards use the existing artist analysis when available and make no additional model calls.

The browser renders the PNG locally. Add any new catalog artwork hosts to the narrowly scoped image patterns in `next.config.ts`. Missing artwork gets a typographic cover. Sharing the file does not update list visibility.
