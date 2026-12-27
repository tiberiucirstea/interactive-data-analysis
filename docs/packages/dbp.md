# DBP — Data-Intensive Query Optimization

> Status: **M1 draft** — problem, alternatives and measurement plan.
> Experiments and results are added in M2; the final decision goes into `docs/adr/`.
> Owner: Tibi.

## 1. Problem

Analysts filter, sort, paginate and aggregate **100,000+ sales** (`GET /api/datasets/:id/sales` and
`GET /api/datasets/:id/aggregates`). The package requires that this work runs in the database,
without loading all rows into memory, and that we show the query plan, before/after timings and
correct pagination.

Typical queries:

| ID | Query | Example |
|---|---|---|
| Q1 | Page of sales, newest first | `sort=soldAt&order=desc&limit=25&offset=0` |
| Q2 | Page deep in the result | same, `offset=50000` |
| Q3 | Date range + city filter | `from=2025-01-01&to=2025-03-31&city=Cluj-Napoca` |
| Q4 | Category filter | `categoryId=2` (needs `sales → products`) |
| Q5 | Aggregate by month | `indicator=sum&groupBy=month` |
| Q6 | Aggregate by category with a date range | `indicator=avg&groupBy=category&from=…&to=…` |

## 2. Baseline (reference implementation)

- Sequelize `findAll` with `where`, `order`, `limit`, `offset`, plus a separate `count` for `meta.total`.
- Aggregations with SQL `GROUP BY` (`sequelize.fn` / `sequelize.query` with replacements).
- Only primary keys, foreign keys and unique constraints; **no extra indexes**.
- Stable order: the chosen column, then `id` (INV-2).

The baseline is measured first, so every optimization has a "before".

## 3. Alternatives

### A. Indexes on `sales`
- Candidates: (`datasetId`, `soldAt`, `id`) for date filters and sorting; (`datasetId`, `city`, `soldAt`);
  (`productId`) for the category join; a covering index (`datasetId`, `soldAt`, `amount`) for aggregations.
- **Pros:** large speed-up for filters and sorting. **Cons:** more disk, slower inserts and seed,
  an index helps only queries whose shape matches it.

### B. Offset pagination vs cursor (keyset) pagination
- **Offset** (`LIMIT 25 OFFSET 50000`): simple, allows jumping to any page, used in the course;
  the database still walks over all skipped rows, so deep pages get slower (Q2).
- **Cursor** (`WHERE (soldAt, id) < (:lastSoldAt, :lastId) LIMIT 25`): constant cost per page,
  no shifting when rows are inserted; no direct jump to page N, more complex API.

### C. Total count
- `COUNT(*)` on every request (exact, but costs a second query) vs counting only on the first page
  and reusing it vs no total at all ("next page exists").

### D. Category filter
- **Join** `sales → products` (normalized, no duplication) vs **denormalized** `categoryId` column in
  `sales` (faster filters and grouping; must stay consistent with the product, written only by the
  seed/import).

### E. Where aggregation runs
- **SQL `GROUP BY`** (chosen direction) vs loading rows and aggregating in JavaScript (rejected:
  breaks the "no loading everything in memory" rule) vs a **pre-aggregated summary table**
  (monthly totals; very fast, but must be rebuilt when data changes).

### F. Loading related data (N+1)
- Eager loading with `include` (one query with a join) vs a query per sale for its product
  (N+1 queries). We count the SQL queries per request to prove there is no N+1.

## 4. Measurement plan

- **Data:** `scripts/seed.js` with a fixed random seed, 100,000 sales, same file for every run.
- **Query plan:** SQLite `EXPLAIN QUERY PLAN` for Q1–Q6, before and after each change
  (e.g. `SCAN sales` before, `SEARCH sales USING INDEX …` after).
  *Note: `EXPLAIN QUERY PLAN` is not covered by the course materials.*
- **Timing:** each query run 20 times after a warm-up; report median and p95, measured in the
  service layer and through HTTP.
- **Environment:** CPU, RAM, OS, Node.js version and SQLite storage (file, not memory) are recorded
  with every result. Results are compared only on the same machine.
- **Query count:** Sequelize `logging` counts SQL statements per request (N+1 check).

Results table (filled in M2):

| Query | Baseline median / p95 | After optimization median / p95 | Plan before → after |
|---|---|---|---|
| Q1 | | | |
| Q2 | | | |
| Q3 | | | |
| Q4 | | | |
| Q5 | | | |
| Q6 | | | |

## 5. Correctness tests

- **INV-2:** for several filter/sort combinations, walk all pages and check that the collected IDs
  equal the IDs from one unpaginated query: no duplicates, no missing rows, same order.
- Equal sort values (same `soldAt`) never move between pages thanks to the `id` tie-breaker.
- Aggregation results are identical before and after each optimization.
- Invalid parameters (unknown sort column, `limit > 100`, negative offset) return `400`.

## 6. Decision

Taken in M2 after the experiments and recorded in `docs/adr/` (problem, alternatives, decision,
experiment, limitations).
