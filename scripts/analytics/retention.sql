-- First observed rank, answer or visible reply starts day zero (UTC).
-- Classify social activity on day zero only. Later returns cannot change
-- the original group. Exclude unfinished observation windows for each rate.
WITH active AS (
  SELECT DISTINCT user_id, day
  FROM activity_days
  WHERE action IN ('rank', 'guest_rank', 'answer', 'reply')
),
first_days AS (
  SELECT user_id, min(day) AS started FROM active GROUP BY user_id
),
cohorts AS (
  SELECT f.*,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM matchups m JOIN matchup_answers a ON a.token = m.token
        WHERE m.sender_id = f.user_id AND a.responder_id <> f.user_id
          AND a.answered_at / 86400 = f.started
      ) THEN 'Received a reply'
      WHEN EXISTS (
        SELECT 1 FROM activity_days d WHERE d.user_id = f.user_id AND d.day = f.started
          AND d.action IN ('friend_list', 'connect', 'answer', 'reply')
      ) THEN 'Other social activity'
      WHEN EXISTS (
        SELECT 1 FROM activity_days d WHERE d.user_id = f.user_id AND d.day = f.started
          AND d.action = 'rank'
      ) THEN 'Signed in without interaction'
      ELSE 'Guest only'
    END AS cohort
  FROM first_days f
),
windows(label, first_day, last_day) AS (
  VALUES ('Day 1', 1, 1), ('Days 1-7', 1, 7), ('Day 7', 7, 7), ('Day 30', 30, 30)
),
results AS (
  SELECT c.cohort, w.label, w.last_day, EXISTS (
    SELECT 1 FROM active a WHERE a.user_id = c.user_id
      AND a.day BETWEEN c.started + w.first_day AND c.started + w.last_day
  ) AS returned
  FROM cohorts c CROSS JOIN windows w
  WHERE c.started + w.last_day < unixepoch() / 86400
)
SELECT cohort, label AS window, count(*) AS eligible, sum(returned) AS returned,
       round(avg(returned) * 100, 1) AS return_pct
FROM results GROUP BY cohort, label, last_day ORDER BY last_day, label, cohort;
