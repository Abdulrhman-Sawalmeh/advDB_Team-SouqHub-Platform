-- Run on a disposable full-scale workload, not a shared production server.
-- Timer values in Performance Schema are picoseconds; convert to milliseconds.
SELECT
  ROW_NUMBER() OVER (ORDER BY SUM_TIMER_WAIT / COUNT_STAR DESC) AS rank_by_mean,
  DIGEST,
  DIGEST_TEXT,
  COUNT_STAR AS executions,
  ROUND(SUM_TIMER_WAIT / COUNT_STAR / 1000000000, 3) AS mean_ms,
  ROUND(SUM_TIMER_WAIT / 1000000000, 3) AS total_ms,
  SUM_ROWS_EXAMINED AS rows_examined,
  SUM_ROWS_SENT AS rows_sent
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = DATABASE()
  AND COUNT_STAR > 0
  AND DIGEST_TEXT LIKE 'SELECT %'
  AND DIGEST_TEXT NOT LIKE 'SELECT @@%'
  AND DIGEST_TEXT NOT LIKE '%performance_schema%'
ORDER BY SUM_TIMER_WAIT / COUNT_STAR DESC
LIMIT 10;
