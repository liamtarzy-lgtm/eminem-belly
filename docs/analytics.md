# Social analytics

**How many pairs play again within a week?** Start there, then compare return rates for people who received a reply and signed-in rankers without recorded social activity. Use Google Analytics 4 (GA4) to investigate where people stop.

## Setup and access

- Set the optional `NEXT_PUBLIC_GA_ID` to the web stream’s `G-` measurement ID before building. Rebuild after changes. Without a valid ID, GA4 and new daily activity collection are off. Existing reports still work.
- Sign in as an admin and open `/admin/analytics`. Set `ADMIN_EMAILS` to a comma-separated list to override the default admin list.
- For the same read-only reports in a terminal, export `DATABASE_URL` and, for Turso, `TURSO_AUTH_TOKEN`. Run `npm run analytics:report` from the repo root. To use an existing `.env.local`, run `node --env-file=.env.local --conditions=react-server --import tsx scripts/analytics/report.ts`.

The reports require the [matchup tables](../scripts/migrate-matchups.ts). The first tracked activity creates any missing analytics tables.

## Reading the reports

- The **[pair report](../scripts/analytics/repeat-matchups.sql)** includes existing answer history. Either person must create another matchup at least 24 hours after the pair’s first answer. The other must respond within seven days of that first answer. Check how often the original recipient initiates a repeat. The last 28 eligible days overlap the all-time total. Pending pairs have less than a week of follow-up.
- The **[return report](../scripts/analytics/retention.sql)** starts the clock on the first UTC day a person makes a ranking choice or placement, answers a matchup, or sees a new reply. The same actions count as returns. Days 1–7 covers any of those days. Day 7 covers that exact day. Only complete windows count.
- The report groups people by their first day, prioritizing a received reply (even offline), then other social activity, then signed-in rankers without interaction, then guests. Opening a friend’s list or accepting a request helps classify a day without counting as a return. Signing in merges guest history. Only same-day guest picks change to signed-in picks.
- The **[category report](../scripts/analytics/categories.sql)** counts distinct people per action and category over 28 UTC days including today. People can appear in several columns. Returns and categories cover the main web app since tracking began. Quick Play and games have separate GA4 events.

Check counts alongside rates. Test accounts, cleared guest cookies and missed events can skew small groups. A higher return rate among social users alone cannot establish that replies caused the difference.

## Finding friction in GA4

Register `kind`, `surface`, `reason`, `view`, `method` and `milestone` as event-scoped custom dimensions for breakdowns. The app maps `source` to `surface`. See the [event and field definitions](../src/lib/analytics/events.ts).

Build separate funnels for senders and recipients. Allow intervening events.

| Question | Steps |
| --- | --- |
| Do rankers reach five items? | `ranking_first_choice` → `ranking_milestone` with `milestone` = 5. Split by `kind`. The first choice is per tab and category. |
| Do people share a matchup? | `matchup_offered` → `share_opened` → `share_completed`. Filter to `surface` = `matchup`. A successful copy or share action cannot confirm delivery. |
| Where do guests stop? | `matchup_opened` with `surface` = `guest` → `matchup_picked` → `matchup_sign_in_prompt` → `matchup_pick_restored` → `matchup_answered`. Check `matchup_answer_failed` by `reason`. |
| Does an answer lead to another challenge? | `matchup_answered` → `share_completed` with `surface` = `challenge_back`. Use the pair report to confirm a repeat between the same two people. |

## Privacy and counting

SongRanker stores one `activity_days` row per viewer, UTC day, action and category. A new reply must be at least half visible in a foreground tab. The private `viewed_replies` table stores just the answer ID to prevent repeat views from creating another active day. `matchup_reply_revisited` is tracked separately.

GA4 receives generic page paths, selected referral domains and allowlisted event fields. Keep names, account IDs, tokens, search terms, titles, choices and raw URLs out of events. Campaign query strings are omitted. The admin page and CLI show aggregates only.

## Taste cards

After five ranked items, signed-in owners can make a 1080 × 1350 PNG from their list. The image includes the type, a description, an item count and up to five favorites. It can be sent even if the underlying list is private. It has no profile or list link. Review the image before sharing.

- For the list funnel, compare `ranking_milestone` at 5 → `list_gate_viewed` → `sign_in_started` → `login` → `list_viewed`. Analyze already signed-in visitors separately.
- For cards, compare `taste_card_requested` → `taste_card_viewed` → `share_completed` with `surface` = `taste_card`. Register `analysis` as an event-scoped dimension to distinguish cloud-assisted tags (`assisted`), local nearest-neighbor predictions (`local_model`) and catalog rules alone (`catalog`). Cloud tags take precedence when the card uses both models. Count `taste_card_failed`, `share_failed` and `taste_card_saved` separately. A save is a download click.
- The native share text invites people to rank their own picks. Compare `taste_card_arrival` → `ranking_first_choice` → `taste_card_viewed` for recipients. The link has a fixed `via=card` marker. Sharing images by themselves and apps that strip the text cannot be attributed. There is no identifier linking the sender to the recipient.
- For friends, compare `also_ranked_shown` → `also_ranked_clicked` → `friend_list_viewed`. For Quick Play, compare `challenge_opened` → `round_started` → `round_completed` → `share_completed` with `surface` = `challenge`.
