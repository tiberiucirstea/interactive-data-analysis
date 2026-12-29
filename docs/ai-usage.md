# AI usage

> Status: **M3** — the AI tools we used, how we checked their work, and one case per student.
> Owners: Tibi (summary and his case), Raluca (her tools and her case).

## 1. Tools

| Who | Tool | Used for |
|---|---|---|
| Tibi | Claude Code (Anthropic) | Server code, models and seed, DBP measurements, load test, the Manage datasets and My analyses pages, and the documentation of these parts |
| Raluca | _Raluca adds her tools here._ | |

## 2. How we worked with the agents

- Both agents read the same brief, `AGENTS.md`: the domain, the split of work, the stack and the rules,
  so the code written with either of them follows the same conventions.
- Every change was made on its own branch. Before each commit we read the diff and ran `npm test`,
  `npm run test:client` and `npm run build`. The other person reviewed the pull request before it was
  merged.
- The numbers in the documentation (times, coverage, load) come from the scripts in this repository
  (`npm run measure:dbp`, `npm run coverage`, `npm run load`), so anyone can run them again. Where a
  document says so, we ran them again on our own laptops.

## 3. Tibi: an index that made queries slower (DBP)

- **Requirement.** The DBP package asks for faster filtering, sorting, pagination and aggregation on
  100,000 sales, with query plans and measurements before and after, without breaking INV-2 (every
  sale appears exactly once over all pages).
- **What the agent did.** It proposed the alternatives and the measurement plan
  (`docs/packages/dbp.md`), then wrote the indexes, the measurement script `scripts/measure-dbp.js`
  and the tests in `server/tests/dbp.test.js`.
- **Inspection.** We did not stop at the times: the script also prints the plan of every query
  (`EXPLAIN QUERY PLAN`), and we compared the variants side by side.
- **Problem found.** Two of the variants, a single (`datasetId`, `soldAt`) index and the three indexes
  without statistics, made some queries over the whole dataset two to three times slower than no index
  at all (total by city 38 → 106 ms, sort by amount 36 → 107 ms). All the seeded sales belong to one
  dataset, so `datasetId = 1` matches every row: SQLite read all 100,000 sales through the index and
  then went to the table for each one, instead of reading the table once.
- **Correction.** The two indexes for the city and product filters end with `soldAt` and `amount`, so
  the totals and the counts for these filters read only the index. `ANALYZE` runs after the seed and
  after every import (`updateStatistics` in `server/database.js`), so SQLite knows how many rows each
  value has and stops choosing the slow plan (sort by amount 107 → 25 ms).
- **Result.** A page of sales 38 → 8 ms, the page at offset 50,000 182 → 56 ms, a filter by date and
  city 32 → 2 ms. Only the average by category over a date range got slower (24 → 33 ms), written
  down as a limitation in `docs/adr/001-sales-indexes.md`. `server/tests/dbp.test.js` checks that the
  results are identical with and without the indexes. Running `npm run measure:dbp` on Tibi's laptop
  gave other times but the same plans, and the load test later confirmed the choice
  (`docs/capacity.md`).
- **What we learned.** An index is not faster by default. The plan has to be checked on data that looks
  like the real data, and the planner needs statistics.

## 4. Raluca

_Raluca adds her case here: requirement, what the agent did, inspection, problem found or check,
correction and result._
