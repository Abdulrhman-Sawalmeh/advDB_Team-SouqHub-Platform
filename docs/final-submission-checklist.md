# Final submission audit — 20 December 2026

Source: instructor's **Final Project Submission** handout, two pages. Deadline:
24 December 2026, 11:59 PM. This matrix distinguishes implemented/tested
features from evidence that must still be captured on the team's actual deployment.

| Requirement | Current evidence / status |
| --- | --- |
| Milestone 1 (10 pts) | Course milestone earlier work; confirm Moodle submission receipt. |
| Marketplace flows (15) | Exact six-service CI passed registration, catalogue, search, cart, checkout, history/merchant sales, admin; tests include cross-tenant denial. |
| Full scale performance / polish (15) | Synthetic SQL counts: 200 stores, 6M orders, 44M events + 6M items; 80% concentrated on 10 stores. Exact order summary reduced first admin response 2.93s to 0.75s; all 18 HTTP trials and six real browser Network requests passed. Verified complete mock dataset at course scale; original external data not available. |
| T01–T02 (10) | Ten ranked controlled Performance Schema digests for final workload plus 20 historical and ten final EXPLAIN ANALYZE plans; before/after rows/time, three write trials and index storage measured. See [course-scale performance](course-scale-performance.md). |
| T04–T05 (10) | Business atomic checkout, order cancellation/restock and audit transactions; real race/tenant tests, real InnoDB 1213 deadlock reproduced and fixed with ordered locks and bounded retry. |
| T06 partitioning (6) | Actual RANGE partitions on physical analytics tables; EXPLAIN verifies narrow/cross-partition access. |
| T07 backup & recovery (8) | Real dump + binlog PITR to separate server, preserves legitimate stock update and excludes mistake. Real UTC scheduled dump fired on 50M mock data (89s, ~400.1 MiB, SHA-256 passed). Independent scheduled small lab archive restored via PITR (1s lab recovery). Team host scheduling/off-host archiving and full-size RTO still deployment-specific. |
| T09 operations (6) | UI health dashboard and visible operational alerts; Kibana saved objects and API logs imported in real ES/Kibana CI. External paging not configured. |
| Schema, ERD and repository (10) | Full structure-only DDL and eight migrations, ORM schema, ERD, code, scripts and README. |
| Submission quality (10) | Report and contribution table prepared for group verification. Video <=15 minutes still to record; Moodle submission and milestone receipt remain group responsibilities. |
| Bonus sharding (+5) | Two distinct MySQL physical analytics shards; tenant routing, API isolation, exact fan-out, DB CHECK constraints. 100k-event lab, not all 44M on shards. |
| Bonus replication and HA (+5) | Real GTID replica with lag/GTIDs, read-only protection, planned manual failover and real API on promoted server. |
| Bonus Elasticsearch (+5) | Verified exact ES 9.3.3 and real catalogue search/sync. |
| Bonus Kibana (+5) | Verified exact Kibana 9.3.3, dashboard import and real API log stream. |

Evidence: [advanced lab](advanced-database.md), [raw outputs](advanced-lab-evidence.txt),
[benchmark](course-scale-performance.md), [ERD](schema-erd.md),
[exact full-stack verification](https://github.com/Abdulrhman-Sawalmeh/advDB_Team-SouqHub-Platform/actions/runs/50340111465).
The grading rubric is the instructor's; implementation does not guarantee any awarded mark.

## Demonstration order (group, maximum 15 minutes)

- First 5 minutes: full dataset row counts, actual shopper and merchant flows,
  denied cross-tenant attempt, browser Network timings. Show limits honestly.
- Next 10 minutes: ranked Performance Schema queries/plans and index costs, transaction
  boundaries, deadlock and correction, partition pruning and tenant-shard routing,
  replica GTID/lag and safe failover, backup/binlog recovery and Kibana dashboard/alerts.
- Every member presents the part they actually led. Record real commands and outputs,
  not simulated claims. Verify the report and contribution table with the team; record the real video.
