# Capacity

> Status: **M1 draft** — workload profile and test plan. Results and the capacity estimate are added in M3.

## 1. Workload profile

The topic sheet fixes the data volume; the other values are **our assumptions**.

| Item | Value |
|---|---|
| Sales rows | ≥ 100,000 (seeded, fixed random seed) |
| Other data | 5 categories, ~200 products, 8 cities, 2 datasets, 3 users |
| Concurrent users | 20 analysts (assumption) |
| Workload mix | 60% paginated sales queries · 30% aggregations · 10% saved-analysis operations |
| Think time | 1–3 s between requests per virtual user |

## 2. Service objectives (assumptions)

| Operation | p95 latency | Error rate |
|---|---|---|
| Paginated sales query | < 500 ms | < 1% |
| Aggregation | < 1 s | < 1% |
| Saved-analysis read/write | < 300 ms | < 1% |

## 3. Load test plan

- **Tool:** k6 or Artillery (to be chosen; not covered by the course materials).
- **Script:** logs in as an analyst, then runs the workload mix above against a dataset with 100,000 sales.
- **Levels:**

| Level | Virtual users | Duration | Purpose |
|---|---|---|---|
| L1 | 5 | 2 min | Light load, reference values |
| L2 | 20 | 2 min | Target load from the profile |
| L3 | 50 | 2 min | Above target, to find where latency or errors grow |

- **Metrics:** throughput (requests/s), p50 and p95 latency, error rate, CPU and memory of the Node.js process.
- **Environment:** recorded with every run (CPU, RAM, OS, Node.js version, production mode, SQLite file).
  Raw requests/s are not compared between different machines.

## 4. Results (M3)

| Level | Throughput | p50 | p95 | Errors | CPU / memory |
|---|---|---|---|---|---|
| L1 | | | | | |
| L2 | | | | | |
| L3 | | | | | |

## 5. Capacity estimate and bottleneck (M3)

- Sustainable load against the objectives in section 2.
- Most likely bottleneck (expected: SQLite queries for deep pages and aggregations, or the single
  Node.js event loop) and how it was identified.
