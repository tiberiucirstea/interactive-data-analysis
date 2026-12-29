# ADR 001 — Indexes on sales and statistics for the query planner (DBP)

- **Status:** accepted (M2) and confirmed by the load test in M3: up to 50 users the p95 of a page of
  sales stays under 82 ms on the laptop and 323 ms on a slower machine (`docs/capacity.md`).
- **Owner:** Tibi. Details and all measurements: `docs/packages/dbp.md`.

## Problem

Analysts filter, sort, paginate and aggregate 100,000 sales. Without extra indexes every request reads
the whole `sales` table, and a page of 25 sales sorts all 100,000 rows first. The page in the middle of
the list (offset 50,000) took 182 ms, a filter by date and city 32 ms.

## Alternatives

- Indexes on `sales`: which columns, in which order, and how many.
- Cursor pagination instead of offset pagination.
- No exact total, or a total counted only once.
- A copy of `categoryId` in `sales` instead of the join with `products`.
- A pre-aggregated table (totals by month) instead of `GROUP BY`.

## Decision

Three indexes, defined in `server/models/index.js`:

| Index | Columns | Used by |
|---|---|---|
| `sales_dataset_sold_at` | `datasetId`, `soldAt` | pages sorted by date, date ranges, the count |
| `sales_dataset_city` | `datasetId`, `city`, `soldAt`, `amount` | city filter, totals by city |
| `sales_dataset_product` | `datasetId`, `productId`, `soldAt`, `amount` | product and category filters, totals by month or product |

`ANALYZE` runs at the end of the seed and after every import, so SQLite knows how many rows each value
has. Offset pagination, the exact count, the join with `products` and `GROUP BY` stay as they are.

## Experiment and tests

- `npm run measure:dbp` measures Q1–Q6 with and without the indexes and prints the plans. Medians:
  Q1 38 → 8 ms, Q2 182 → 56 ms, Q3 32 → 2 ms, Q4 44 → 7 ms, Q5 46 → 36 ms, Q6 24 → 33 ms.
- With only one index, or without `ANALYZE`, some queries over the whole dataset became two to three
  times slower than without indexes. With the chosen variant, only Q6 is slower (see Limitations).
- Q7, the series that sends every sale to the browser, was measured later on a slower machine: with the
  indexes it takes 226 ms instead of 202 ms, for the same reason as Q6 (`docs/packages/dbp.md`, section 4).
- `server/tests/dbp.test.js` checks that pages, totals and aggregates are identical with and without the
  indexes, that the seed creates the indexes and their statistics, and that the measurement script
  works. `server/tests/sales.test.js` walks every page (INV-2).

## Limitations

- The database file grows from 4.2 MB to 13.9 MB, and the seed takes 0.5 s more.
- Q6 is slower (24 → 33 ms), still far below the 1 s objective.
- Deep pages still read every skipped row (56 ms at offset 50,000). A cursor would take 1 ms, but the
  API and the page numbers would change. The load test showed no problem, so we keep the offset.
- The statistics are updated only by the seed and the import. If sales are changed another way,
  `ANALYZE` must be run again.
- The measurements were made on one machine; on another, run `npm run measure:dbp` again.
