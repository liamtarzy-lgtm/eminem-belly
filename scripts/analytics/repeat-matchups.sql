-- SongRanker | Do the same two people play again?
-- Read-only SQLite / Turso query for the existing matchups and matchup_answers tables.
-- Only aggregate counts leave the database. No names, choices, tokens or IDs are reported.
--
-- A pair starts when one account answers the other's matchup for the first time.
-- A repeat requires a fresh matchup created at least 24 hours after that answer
-- and answered by the same pair before 168 hours have elapsed, in either direction.
-- A delayed response to an old batch of links cannot count as a repeat.
-- "Recipient started a repeat" counts pairs where the first responder sent a
-- qualifying later matchup and the original sender answered it.
--
-- The last 28 eligible days cover first answers from 35 to 7 days ago.
-- All eligible pairs include that window. Don't add the two rows together.
-- The final row shows pairs still awaiting a full week. A blank rate is unknown.
-- Results reflect retained account history, including any internal testers.
-- Pairing two accounts does not require a formal in-app friendship.
WITH
  clock AS (SELECT unixepoch('now') AS as_of),
  exchanges AS (
    SELECT min(m.sender_id, a.responder_id) AS person_a,
           max(m.sender_id, a.responder_id) AS person_b,
           m.sender_id, m.created_at, a.answered_at, a.id AS answer_id
    FROM matchup_answers AS a
    JOIN matchups AS m ON m.token = a.token
    CROSS JOIN clock
    WHERE m.sender_id <> a.responder_id
      AND a.answered_at BETWEEN m.created_at AND clock.as_of
  ),
  history AS (
    SELECT *,
           first_value(answered_at) OVER pair_order AS first_answer,
           first_value(sender_id) OVER pair_order AS first_sender
    FROM exchanges
    WINDOW pair_order AS (
      PARTITION BY person_a, person_b ORDER BY answered_at, answer_id
    )
  ),
  pairs AS (
    SELECT person_a, person_b, first_answer,
           max(created_at >= first_answer + 86400
               AND answered_at < first_answer + 7 * 86400) AS repeated,
           max(created_at >= first_answer + 86400
               AND answered_at < first_answer + 7 * 86400
               AND sender_id <> first_sender) AS recipient_started
    FROM history
    GROUP BY person_a, person_b, first_answer
  ),
  cohorts(sort_order, cohort, eligible) AS (
    VALUES (1, 'Last 28 eligible days', 1),
           (2, 'All eligible pairs', 1),
           (3, 'Awaiting a full week', 0)
  )
SELECT c.cohort,
       count(p.first_answer) AS pairs_with_an_answer,
       CASE WHEN c.eligible THEN coalesce(sum(p.repeated), 0) END AS repeat_pairs,
       CASE WHEN c.eligible THEN coalesce(sum(p.recipient_started), 0) END AS recipient_started_a_repeat,
       CASE WHEN c.eligible THEN round(100.0 * avg(p.repeated), 1) END AS repeat_pct
FROM cohorts AS c
CROSS JOIN clock
LEFT JOIN pairs AS p
  ON (p.first_answer <= clock.as_of - 7 * 86400) = c.eligible
 AND (c.sort_order <> 1 OR p.first_answer > clock.as_of - 35 * 86400)
GROUP BY c.sort_order, c.cohort, c.eligible
ORDER BY c.sort_order;
