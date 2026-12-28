# DBP — Data-Intensive Query Optimization

> Status: **M3** — problem, alternatives, measurement plan, measurements and the decision
> (`docs/adr/001-sales-indexes.md`). The load test (`docs/capacity.md`) measures the same queries
> under load. Owner: Tibi.

## 1. Problem

Analysts filter, sort, paginate and aggregate **100,000+ sales** (`GET /api/datasets/:id/sales` and
`GET /api/datasets/:id/aggregates`). The package requires that this work runs in the database,
without loading all rows into memory, and that we show the query plan, before/after timings and
correct pagination.

Typical queries:

| ID | Query | Example |
|---|---|---|
| Q1 | Page of sales, newest first | `sort=soldAt&order=desc&limit=25&offset=0` |
| Q2 | Page in the middle of the result | same, `offset=50000` |
| Q3 | Date range + city filter | `from=2025-01-01&to=2025-03-31&city=Cluj-Napoca` |
| Q4 | Category filter | `categoryId=2` (needs `sales → products`) |
| Q5 | Aggregate by month | `indicator=sum&groupBy=month` |
| Q6 | Aggregate by category with a date range | `indicator=avg&groupBy=category&from=…&to=…` |
| Q7 | All sales of the dataset, for the client computation (WRK) | `GET /api/datasets/:id/series` |

Q7 is the one request that reads every sale of a dataset, on purpose (section 3, G).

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
- **Result:** chosen, three indexes (section 4). `id` is not needed at the end of an index, because
  SQLite stores the row id (here `id`) in every index.

### B. Offset pagination vs cursor (keyset) pagination
- **Offset** (`LIMIT 25 OFFSET 50000`): simple, allows jumping to any page;
  the database still walks over all skipped rows, so deep pages get slower (Q2).
- **Cursor** (`WHERE (soldAt, id) < (:lastSoldAt, :lastId) LIMIT 25`): constant cost per page,
  no shifting when rows are inserted; no direct jump to page N, more complex API.
- **Result:** measured, not adopted for now. With the index, the page at offset 50,000 takes 56 ms
  with an offset and 1 ms with a cursor. 56 ms is far below the 500 ms objective, and the page shows
  page numbers, so we keep the offset.

### C. Total count
- `COUNT(*)` on every request (exact, but costs a second query) vs counting only on the first page
  and reusing it vs no total at all ("next page exists").
- **Result:** we keep the exact count. With the indexes it reads only an index: about 5 ms for all
  100,000 sales, and much less with filters.

### D. Category filter
- **Join** `sales → products` (normalized, no duplication) vs **denormalized** `categoryId` column in
  `sales` (faster filters and grouping; must stay consistent with the product, written only by the
  seed/import).
- **Result:** we keep the join. With the index on (`datasetId`, `productId`, …), SQLite reads the
  category's products first and then only their sales: Q4 went from 44 ms to 7 ms.

### E. Where aggregation runs
- **SQL `GROUP BY`** (chosen direction) vs loading rows and aggregating in JavaScript (rejected:
  breaks the "no loading everything in memory" rule) vs a **pre-aggregated summary table**
  (monthly totals; very fast, but must be rebuilt when data changes).
- **Result:** we keep `GROUP BY`. Q5 reads only an index and takes 36 ms, far below the 1 s objective,
  so a summary table is not needed.

### F. Loading related data (N+1)
- Eager loading with `include` (one query with a join) vs a query per sale for its product
  (N+1 queries). We count the SQL queries per request to prove there is no N+1.
- **Result:** a page of sales runs 2 statements (the count and the page with its joins), an
  aggregate 1 or 2 (the second reads the names of the groups), whatever the page size. No N+1.

### G. The series for the client computation (Q7)
- **Why it reads every sale:** the WRK computation compares every two weeks of the dataset in the
  browser (`docs/packages/wrk.md`), so it needs all the sales. The page asks for them once, at the
  first run of the computation, and keeps them.
- **What keeps it small:** one query with only the four columns the computation uses; plain rows
  instead of Sequelize objects; the sales are read in date order through `sales_dataset_sold_at`, so
  SQLite does not sort them; the answer has one array per column, so the field names are not repeated
  (3.4 MB for 100,000 sales, against 7.1 MB as a list of objects).
- **Alternatives:**
  - totals per day, product and city with `GROUP BY`: 94,241 groups for 100,000 sales, only 6% fewer
    rows, and the computation would no longer start from the sales;
  - sending the rows one by one (streaming): the server would hold fewer rows at a time, but the
    browser still receives and keeps all of them, and the code is more complex;
  - compressing the answer (gzip): 0.4 MB instead of 3.4 MB, but it needs another package and helps
    only on a slow network.
- **Result:** we keep one query with one array per column. One call takes about 226 ms and 36 MB of
  memory (section 4, "The series").
- **Limits:** the time, the answer and the memory grow with the number of sales (about 10 times for
  1,000,000 sales), and users who start the computation at the same time add up their memory. The
  load test does not include this request (`docs/capacity.md`, section 5).

## 4. Measurement plan

- **Data:** `scripts/seed.js` with a fixed random seed, 100,000 sales, same file for every run.
- **Query plan:** SQLite `EXPLAIN QUERY PLAN` for Q1–Q6, before and after each change
  (e.g. `SCAN sales` before, `SEARCH sales USING INDEX …` after).
- **Timing:** each query run 20 times after a warm-up; report median and p95, measured in the
  service layer and through HTTP.
- **Environment:** CPU, RAM, OS, Node.js version and SQLite storage (file, not memory) are recorded
  with every result. Results are compared only on the same machine.
- **Query count:** Sequelize `logging` counts SQL statements per request (N+1 check).
- **Answer and memory:** the size of one HTTP answer, and how much the heap grows during one call in
  the service layer. The memory is an estimate, measured only when Node.js runs with `--expose-gc`,
  which `npm run measure:dbp` does.

How to repeat the measurements on another machine:

```bash
npm run seed                                  # 100,000 sales, with the indexes and their statistics
npm run measure:dbp -- --without-indexes      # baseline, on a temporary copy without indexes
npm run measure:dbp                           # with the indexes
```

`scripts/measure-dbp.js` prints the environment, a table of times (in the service layer and through
HTTP), answer sizes and memory, and the plan of every SQL statement.

### Results

Median / p95 in milliseconds, in the service layer, 20 runs after 3 warm-up runs. Environment:
Intel Xeon 2.60 GHz × 4, 16 GB RAM, Linux, Node.js 22.23.5, SQLite 3.52.0, database file.
Through HTTP each query takes about 3 ms more.

| Query | Before | After | Plan before → after |
|---|---|---|---|
| Q1 | 37.8 / 38.6 | 8.0 / 8.8 | `SCAN Sale` + `TEMP B-TREE FOR ORDER BY` → `SEARCH … INDEX sales_dataset_sold_at`, no sorting |
| Q2 | 181.7 / 188.2 | 55.7 / 58.1 | same as Q1; the 50,000 skipped rows are still read, but from the index |
| Q3 | 31.8 / 32.3 | 2.4 / 2.9 | `SCAN Sale` → `SEARCH … INDEX sales_dataset_city (datasetId=? AND city=? AND soldAt>? AND soldAt<?)` |
| Q4 | 43.5 / 44.5 | 7.3 / 8.0 | `SCAN Sale` → `SCAN Product` + `SEARCH … COVERING INDEX sales_dataset_product (datasetId=? AND productId=?)` |
| Q5 | 45.6 / 46.3 | 36.2 / 36.9 | `SCAN Sale` → `SEARCH … COVERING INDEX sales_dataset_product` (reads only the index) |
| Q6 | 24.2 / 24.5 | 32.7 / 39.4 | `SCAN Sale` → `SEARCH … INDEX sales_dataset_sold_at (datasetId=? AND soldAt>? AND soldAt<?)` |
| Q2 with a cursor | 16.6 / 17.1 | 0.9 / 1.0 | alternative B, not in the API |

"Covering" means that the index has every column the query needs, so the table itself is not read.

### Variants we tried

Median in milliseconds, same machine, in a separate run (so the numbers differ a little from the table
above). Besides Q1–Q6, two queries that read the whole dataset: a page of sales sorted by amount, and
the total by city.

| Variant | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Sort by amount | Total by city |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| No indexes | 36.9 | 182.7 | 32.2 | 43.6 | 45.8 | 24.4 | 36.3 | 37.5 |
| Only (`datasetId`, `soldAt`) | 7.3 | 53.3 | 12.1 | 90.2 | 102.9 | 28.0 | 106.0 | 105.6 |
| The three indexes, without `ANALYZE` | 8.0 | 54.6 | 2.5 | 11.0 | 36.0 | 28.0 | 107.2 | 11.0 |
| **The three indexes with `ANALYZE` (chosen)** | 7.6 | 55.2 | 2.4 | 7.3 | 35.9 | 28.6 | 25.3 | 10.9 |

What we learned:

- **An index can make a query slower.** All seeded sales belong to one dataset, so `datasetId = 1`
  matches every row. With only (`datasetId`, `soldAt`), SQLite reads all 100,000 sales through the
  index and jumps to the table for each one, which is two to three times slower than reading the table
  once (Q4, Q5, sorting by amount, total by city).
- **Extra columns at the end of an index avoid reading the table.** `sales_dataset_product` and
  `sales_dataset_city` end with `soldAt` and `amount`, so Q5, the total by city and the counts for Q3
  and Q4 read only the index.
- **The planner needs statistics.** Without `ANALYZE`, sorting by amount still went through an index
  (107 ms). With the statistics, SQLite knows how many rows each value has and chooses a better plan
  (25 ms). The seed and every import run `ANALYZE` at the end (`updateStatistics` in
  `server/database.js`); it takes about 40 ms for 100,000 sales.

Costs: the database file grows from 4.2 MB to 13.9 MB, the seed from 3.7 s to 4.2 s, and Q6 is
slower (24 → 33 ms): it reads about a quarter of the sales through the date index instead of reading the
whole table. All the times stay far below the p95 objectives in `docs/capacity.md` (500 ms for a page, 1 s for
an aggregation).

### The series (Q7)

Measured later, on a slower cloud machine, so these numbers are not compared with the tables above:
Intel Xeon 2.10 GHz × 4, 16 GB RAM, Linux, Node.js 22.23.5, SQLite 3.52.0, database file, 100,000 sales.

| | Without indexes | With the indexes |
|---|---|---|
| Service median / p95 (ms) | 201.5 / 216.3 | 225.9 / 237.8 |
| HTTP median / p95 (ms) | 247.8 / 267.0 | 262.9 / 280.9 |
| Answer | 3.4 MB | 3.4 MB |
| Memory of one call | 35.9 MB | 35.9 MB |
| Plan | `SCAN Sale` + `USE TEMP B-TREE FOR ORDER BY` | `SEARCH Sale USING INDEX sales_dataset_sold_at (datasetId=?)` |

- With the index Q7 is about 10% slower, for the same reason as Q6: it reads every sale through the
  index instead of reading the table once and sorting it. The difference, about 25 ms, is small next
  to the computation that follows in the browser, which takes seconds.
- Through HTTP it takes about 40 ms more than in the service layer: turning 100,000 sales into JSON.
- Most of the 36 MB is temporary (the rows read from the database before they are copied into the four
  arrays) and is freed after the answer is sent: after a garbage collection, the arrays and the JSON
  text together kept about 7 MB.

## 5. Correctness tests

Implemented in `server/tests/sales.test.js` and `server/tests/dbp.test.js`:

- **INV-2:** for several filter/sort combinations, walk all pages and check that the collected IDs
  equal the IDs from one unpaginated query: no duplicates, no missing rows, same order.
- Equal sort values (same `soldAt`) never move between pages thanks to the `id` tie-breaker.
- Aggregation results are identical before and after each optimization.
- Invalid parameters (unknown sort column, `limit > 100`, negative offset) return `400`.

## 6. Decision

The three indexes on `sales`, with `ANALYZE` after the seed and after every import; offset pagination,
the exact count, the join for categories and SQL `GROUP BY` stay as they are. The series (Q7) reads all
the sales of a dataset on purpose, for the client computation (section 3, G). Details:
`docs/adr/001-sales-indexes.md`.
