# Testing

> Status: **M3** — test plan, all the tests, the final coverage report and the gap analysis.
> Owners: Tibi (server, DBP, load test), Raluca (client, WRK, end-to-end test).

Each person writes the tests for their own code. Tests are added in the same pull request as the
code they check. The codes AC and INV refer to `docs/requirements.md`.

## 1. Types of tests

| Type | What it checks | Tool | Owner |
|---|---|---|---|
| Unit | Business rules and pure functions | `node:test` (server), Vitest (client) | Both |
| Integration | API together with the database | `node:test`, temporary SQLite database | Tibi |
| Component | React components, as the user sees them | Vitest, Testing Library | Raluca |
| End-to-end | One complete workflow in a real browser | Playwright (`tests/e2e/`) | Raluca |
| Load | Response times under load | k6 (`load/workload.js`, `npm run load`), see `docs/capacity.md` | Tibi |

## 2. Server tests

### Existing (75 tests)

| Area | File | Tests |
|---|---|---:|
| Health check and error format | `server/tests/health.test.js` | 3 |
| Models and constraints (INV-6) | `server/tests/models.test.js` | 9 |
| Seed data and the sample import file | `server/tests/seed.test.js` | 5 |
| Login, logout, `/api/me`, expired and revoked tokens, roles | `server/tests/auth.test.js` | 8 |
| Dataset catalogue and single dataset: what each role sees, status filter, invalid input | `server/tests/datasets.test.js` | 5 |
| Sales list (filters, sorting, pagination, invalid input), facets, `/series`, which datasets each role can query | `server/tests/sales.test.js` | 9 |
| Aggregates (total, average, count by month, category, city, product), filters, CSV export, invalid input | `server/tests/aggregates.test.js` | 7 |
| Creating datasets, allowed and refused transitions, import (valid file, invalid line, missing file, retry, statistics updated after the import), admin only | `server/tests/lifecycle.test.js` | 7 |
| Saved analyses: saving, list, reopening, renaming, changing the settings, deleting; another user's analysis → `404` (INV-4, AC-2.6); names unique for each user (AC-2.4); only datasets the user can open; invalid input | `server/tests/analyses.test.js` | 7 |
| Exchange rate with the local simulator: correct rate, asked once a day; provider error, malformed answer, timeout and no connection → `503` (AC-3.2, AC-3.3); invalid parameters; checking the provider's answer | `server/tests/exchangeRates.test.js` | 6 |
| DBP: the seed creates the indexes and their statistics; pages (INV-2), totals, aggregates and the series identical with and without the indexes; the measurement script, with plans, answer sizes and memory | `server/tests/dbp.test.js` | 3 |
| Sensitive data: no response of any endpoint, for any role, with or without a token, contains a password hash, a salt, a token hash or their field names | `server/tests/sensitiveData.test.js` | 1 |
| Production mode: the built page and its own addresses, its files, a missing file, unknown API addresses; without a build only the API | `server/tests/production.test.js` | 2 |
| Load test script, with a stand-in for k6: every level runs with working tokens, the measurements are read and reported, a missed objective, a k6 failure, no k6, no database | `server/tests/loadTest.test.js` | 3 |

## 3. Client tests

### Existing (85 tests)

| Area | File | Tests |
|---|---|---:|
| Similar weeks computation (WRK) | `client/src/compute/similarWeeks.test.js` | 9 |
| The worker: exactly the same result as the main thread (INV-1), its progress | `client/tests/worker.test.js` | 2 |
| Measuring how long the page is blocked | `client/src/compute/pauseMonitor.test.js` | 1 |
| Requests to the server and their errors | `client/src/api/request.test.js` | 4 |
| Login, logout and the login after it, protected pages, admin link | `client/tests/login.test.jsx` | 7 |
| Dataset catalogue: loading, list, empty list, error and retry, expired session | `client/tests/datasets.test.jsx` | 4 |
| Similar weeks on the page: result, times, loading the sales once, changing the dataset, errors; in the worker: the same result, Cancel, a worker error | `client/tests/similarWeeks.test.jsx` | 8 |
| Explore page: sales table, filters, sorting, pages, unknown page or filter value, empty result, errors | `client/tests/explore.test.jsx` | 11 |
| Chart section: indicators and groupings, order of the groups, the same filters as the sales table, page kept, bars, line with gaps, the 20 largest values, empty result, error and retry | `client/tests/chart.test.jsx` | 11 |
| Dataset management (admin): only the action allowed in each status, creating a dataset, a name already used, an import that succeeds or fails, buttons disabled while the server works, archive and restore, a change another admin made first, empty list, error and retry | `client/tests/admin.test.jsx` | 8 |
| My analyses: the list, the address that Open builds and the Explore page it opens, rename, a name already used, cancel, delete only after a confirmation, buttons disabled while the server works, an analysis that no longer exists, empty list, error and retry | `client/tests/analyses.test.jsx` | 7 |
| Currency: all amounts of the page in EUR with the rate and its date; amounts in RON while the rate loads and when it is not available (AC-3.2, AC-3.3) | `client/tests/currency.test.jsx` | 4 |
| Export of the chart result as CSV and JSON, in the currency that is shown (AC-3.1) | `client/tests/export.test.jsx` | 4 |
| Save analysis: the saved settings, the message after saving, an empty name, a name already used, Cancel (AC-2.4) | `client/tests/saveAnalysis.test.jsx` | 5 |

Component tests use controlled data instead of the real server, so they are fast and repeatable.

## 4. Architectural packages

- **WRK** (Raluca): the same result on the main thread and in the worker (INV-1, AC-2.7), special
  cases and cancellation. Tests and measurements: `docs/packages/wrk.md`, sections 4 and 5.
- **DBP** (Tibi): correct pagination, query plans and times before and after optimization.
  Tests and measurements: `docs/packages/dbp.md`, sections 4 and 5.

## 5. End-to-end test

One complete analyst workflow, in a real browser, with the real server and a small seeded database:

1. Log in as an analyst.
2. Open a dataset from the catalogue.
3. Filter the sales by city and check the table.
4. Show a chart and save the analysis.
5. Open the saved analysis and check that the same settings are restored.
6. Log out.

The test is `tests/e2e/analyst.spec.js`. It starts its own server on port 3100 with 3,000 sales in memory, so the
development database is not used.

## 6. Test data

- Automated tests use small datasets and a temporary database, never the development database.
- Performance measurements use the full dataset of 100,000 sales, with a fixed random seed.
- Tests do not call the real exchange-rate service; they use the local simulator.

## 7. Coverage

| Measure | Target for our server code |
|---|---:|
| Statements | at least 70% |
| Branches | at least 60% |

- Excluded: dependencies, the test files themselves, generated code, configuration and migrations.
  Any other exclusion is listed here with a reason.
- The coverage tool must report **statements**, not only lines.
- Tool: **c8** with its `--experimental-monocart` option, set in `.c8rc.json`. Without that option, c8
  computes statements per line, so they always equal lines; with it, c8 counts real statements.
  Node's built-in coverage reports only lines, branches and functions.
- `npm run coverage` prints the table and fails when a target is not met.
- Coverage shows which code was run, not that it is correct, so the critical rules (INV-1 to INV-6)
  always have their own tests.

## 8. How to run the tests

| Command | What it runs | Status |
|---|---|---|
| `npm test` | Server tests | Available |
| `npm run test:client` | Client tests | Available |
| `npm run coverage` | Server tests with the coverage report | Available |
| `npm run test:e2e` | End-to-end test (builds the page first; needs `npx playwright install chromium` once) | Available |
| `npm run load` | Load test (needs k6, about 7 minutes; not part of `npm test`) | Available |

All tests must pass before a pull request is merged.

## 9. Schedule

| Milestone | Tests |
|---|---|
| M2 | Server unit and integration tests, first client tests, initial coverage report, first DBP measurements, WRK measurements on the main thread |
| M3 | Remaining client tests, end-to-end test, WRK worker tests and measurements, load test, final coverage and gap analysis |

## 10. Results and gaps

Coverage results for the server code (`server/**` and `scripts/**`, `npm run coverage`):

| Date | Tests | Statements | Branches |
|---|---:|---:|---:|
| 2026-12-28 (M2) | 70 | 94.6% | 89.86% |
| 2026-12-28 (load test added) | 75 | 93.58% | 87.53% |
| 2026-12-29 (series measured) | 75 | 93.65% | 88% |

Lines that the tests do not run:

| File | Lines | Why |
|---|---|---|
| `server/server.js` | 14–38 | Starts the server on a port and stops it on Ctrl+C. The tests start the app with `createApp` on a random port instead; checked by hand with `npm start`. |
| `scripts/seed.js` | 194–207 | Command-line part. The tests call `seed()` directly; checked by hand with `npm run seed`. |
| `scripts/measure-dbp.js` | 219–229 | Command-line part. The tests call `measure()` and `report()` directly; checked by hand with `npm run measure:dbp`. |
| `scripts/load-test.js` | 41–44, 171–178 | The sample taken every second (the stand-in for k6 finishes sooner) and the command-line part; checked by hand with `npm run load`. |
| `server/app.js` | 62–65 | Request body larger than 16 kB (`413`) and an unexpected error (`500`). |
| `server/database.js` | 21–22 | Closing the connection when the database file cannot be opened. |
| `server/services/imports.js` | 51 | The import file exists but cannot be read (for example, no permission). |
| `server/routes/analyses.js`, `server/routes/datasets.js` | 71, 95 | A database error other than a duplicate name while saving; it goes to the `500` handler. |
| `server/services/sales.js` | 106 (one branch) | Two groups with the same name, for example two products with the same name, are ordered by id; no test has two such products. |

The coverage report is required for the backend code, so it measures only `server/**` and `scripts/**`.
The client code is checked by its own 85 tests (section 3) and the end-to-end test, without a coverage
report.

Insufficiently tested functionality:

| Functionality | What is not tested | Risk |
|---|---|---|
| Unexpected errors | No test causes a `500` or sends a body over 16 kB. The handler answers with a fixed message, without details. | Low |
| Starting the server and the scripts from the command line | Only checked by hand. | Low |
| Response times under load | Measured by `npm run load` at three levels (`docs/capacity.md`), not by `npm test`: it needs k6 and takes about 7 minutes. | Low |
| The real Web Worker | The client tests run the worker code on the same thread (`client/tests/fakeWorker.js`), because the simulated page has no workers. The real worker was checked by hand in Safari and Chrome (`docs/packages/wrk.md`). | Low |
| End-to-end workflows | The end-to-end test covers the analyst workflow only; the admin workflow, EUR and export are covered by the component and server tests. | Low |
| The real exchange-rate provider | The tests use the local simulator; the real provider was checked by hand once (a rate of 0.18695 for 2026-12-24). | Low |
| Phone layout | Checked by hand at 390 px wide; no automated test. | Low |

## 11. Acceptance criteria and invariants

Each criterion and invariant of `docs/requirements.md` and the tests that check it.

| Criterion | Server tests | Client and end-to-end tests |
|---|---|---|
| AC-1.1 Analysts see only `ready` datasets | `datasets.test.js` | `datasets.test.jsx` |
| AC-1.2 Filters, also combined | `sales.test.js` | `explore.test.jsx`, `analyst.spec.js` |
| AC-1.3 Sorting | `sales.test.js` | `explore.test.jsx` |
| AC-1.4 Server pages (25 by default, at most 100) | `sales.test.js` | `explore.test.jsx` |
| AC-1.5, INV-2 Every sale exactly once over all pages | `sales.test.js`, `dbp.test.js` | — |
| AC-1.6 Invalid parameters give `400` | `sales.test.js`, `datasets.test.js`, `aggregates.test.js`, `analyses.test.js` | `explore.test.jsx` |
| AC-1.7 Loading and empty states | — | `datasets.test.jsx`, `explore.test.jsx`, `chart.test.jsx` |
| AC-2.1 Indicators and groupings | `aggregates.test.js` | `chart.test.jsx` |
| AC-2.2 The chart uses the active filters | `aggregates.test.js` | `chart.test.jsx` |
| AC-2.3 Bar or line chart, and a table | — | `chart.test.jsx` |
| AC-2.4 Save under a unique name | `analyses.test.js` | `saveAnalysis.test.jsx`, `analyst.spec.js` |
| AC-2.5 Own analyses: open, rename, delete | `analyses.test.js` | `analyses.test.jsx`, `analyst.spec.js` |
| AC-2.6, INV-4 Another user's analysis gives `404` | `analyses.test.js` | — |
| AC-2.7, INV-1 The same result in the worker and on the main thread | — | `worker.test.js`, `similarWeeks.test.jsx` |
| AC-3.1 Export as CSV and JSON | `aggregates.test.js` | `export.test.jsx` |
| AC-3.2 Amounts in RON or EUR | `exchangeRates.test.js` | `currency.test.jsx` |
| AC-3.3 Without a rate, the page stays in RON | `exchangeRates.test.js` | `currency.test.jsx` |
| AC-4.1 The admin creates a `draft` dataset | `lifecycle.test.js` | `admin.test.jsx` |
| AC-4.2 Only the allowed transitions | `lifecycle.test.js` | `admin.test.jsx` |
| AC-4.3, INV-5 An invalid transition gives `409` and changes nothing | `lifecycle.test.js` | `admin.test.jsx` |
| AC-4.4 An analyst's lifecycle request gives `403` | `lifecycle.test.js` | `login.test.jsx` |
| AC-4.5, INV-3 Analysts reach a dataset only while it is `ready` | `datasets.test.js`, `sales.test.js`, `analyses.test.js`, `lifecycle.test.js` | — |
| INV-6 Valid quantities, amounts, prices and references | `models.test.js`, `lifecycle.test.js` | — |

Server tests are in `server/tests/`, client tests in `client/tests/` (`similarWeeks.test.js` and
`pauseMonitor.test.js` in `client/src/compute/`), and the end-to-end test in `tests/e2e/`.
