-- Distinct people per category over 28 UTC calendar days, including today.
-- Actions on different days or devices by the same account count only once.
SELECT kind,
       count(DISTINCT CASE WHEN action IN ('rank', 'guest_rank') THEN user_id END) AS rankers,
       count(DISTINCT CASE WHEN action = 'friend_list' THEN user_id END) AS friend_views,
       count(DISTINCT CASE WHEN action = 'answer' THEN user_id END) AS responders,
       count(DISTINCT CASE WHEN action = 'reply' THEN user_id END) AS readers
FROM activity_days
WHERE day BETWEEN unixepoch() / 86400 - 27 AND unixepoch() / 86400
  AND kind IN ('songs','movies','shows','books') AND action <> 'connect'
GROUP BY kind
ORDER BY rankers DESC, kind;
