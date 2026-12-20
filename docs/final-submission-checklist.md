# Final submission audit — 20 December 2026

Source: instructor's **Final Project Submission** handout, two pages. Deadline:
24 December 2026, 11:59 PM. This matrix distinguishes implemented/tested
features from evidence that must still be captured on the team's actual deployment.

| Requirement | Current evidence / status |
| --- | --- |
| Milestone 1 (10 pts) | Course milestone earlier work; confirm Moodle submission receipt. |
| Marketplace flows (15) | Exact six-service CI passed registration, catalogue, search, cart, checkout, history/merchant sales, admin; tests include cross-tenant denial. |
| Full scale performance / polish (15) | Synthetic SQL counts: 200 stores, 6M orders, 44M events + 6M items; 80% concentrated on 10 stores. Previous report plans measured DB times, not full HTTP latencies. The original provided dataset, all browser flows, and every 1s/2s threshold still require direct demonstration. |
| T01–T02 (10) | Six report query plans measured three times before/after indexes and tuned joins. Need ten ranked Performance Schema digests with plans, rows examined, measured index write/storage cost; use `backend/sql/advanced/slow-digests.sql` as starting point. |
| T04–T05 (10) | Business atomic checkout, order cancellation/restock and audit transactions; real race/tenant tests, real InnoDB 1213 deadlock reproduced and fixed with ordered locks and bounded retry. |
| T06 partitioning (6) | Actual RANGE partitions on physical analytics tables; EXPLAIN verifies narrow/cross-partition access. |
| T07 backup & recovery (8) | Real dump + binlog PITR to separate server, preserves legitimate stock update and excludes mistake. Schedule script/example provided; deployed recurring backups and full-size RTO remain to prove. |
| T09 operations (6) | UI health dashboard and visible operational alerts; Kibana saved objects and API logs imported in real ES/Kibana CI. External paging not configured. |
| Schema, ERD and repository (10) | Full structure-only DDL and seven migrations, ORM schema, ERD, code, scripts and README. |
| Submission quality (10) | Group still needs the real <=15-minute video, <=10-page PDF report and accurate individual contribution table. |
| Bonus sharding (+5) | Two distinct MySQL physical analytics shards; tenant routing, API isolation, exact fan-out, DB CHECK constraints. 100k-event lab, not all 44M on shards. |
| Bonus replication and HA (+5) | Real GTID replica with lag/GTIDs, read-only protection, planned manual failover and real API on promoted server. |
| Bonus Elasticsearch (+5) | Verified exact ES 9.3.3 and real catalogue search/sync. |
| Bonus Kibana (+5) | Verified exact Kibana 9.3.3, dashboard import and real API log stream. |

Evidence: [advanced lab](advanced-database.md), [raw outputs](advanced-lab-evidence.txt),
[benchmark](final-review-verification.md), [ERD](schema-erd.md),
[exact full-stack verification](https://github.com/Abdulrhman-Sawalmeh/advDB_Team-SouqHub-Platform/actions/runs/50340111465).
The grading rubric is the instructor's; implementation does not guarantee any awarded mark.

## Demonstration order (group, maximum 15 minutes)

- First 5 minutes: full dataset row counts, actual shopper and merchant flows,
  denied cross-tenant attempt, browser Network timings. Show limits honestly.
- Next 10 minutes: ranked Performance Schema queries/plans and index costs, transaction
  boundaries, deadlock and correction, partition pruning and tenant-shard routing,
  replica GTID/lag and safe failover, backup/binlog recovery and Kibana dashboard/alerts.
- Every member presents the part they actually led. Record real commands and outputs,
  not simulated claims. Prepare the PDF report and individual contribution table with the team.
