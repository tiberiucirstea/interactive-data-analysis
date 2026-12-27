# Testing

> Status: **M1 draft** — test plan. Results, the coverage report and the gap analysis are added in
> M2 and M3.
> Owners: Tibi (server, DBP, load test), Raluca (client, WRK, end-to-end test).

Each person writes the tests for their own code. Tests are added in the same pull request as the
code they check. The codes AC and INV refer to `docs/requirements.md`.

## 1. Types of tests

| Type | What it checks | Tool | Owner |
|---|---|---|---|
| Unit | Business rules and pure functions | `node:test` (server), Vitest (client) | Both |
| Integration | API together with the database | `node:test`, temporary SQLite database | Tibi |
| Component | React components, as the user sees them | Vitest, Testing Library | Raluca |
| End-to-end | One complete workflow in a real browser | Playwright (proposed) | Raluca |
| Load | Response times under load | See `docs/capacity.md` | Tibi |

*Note: Playwright is not covered by the course materials.*

## 2. Server tests

### Existing (16 tests)

| Area | File | Tests |
|---|---|---:|
| Health check and error format | `server/tests/health.test.js` | 3 |
| Models and constraints (INV-6) | `server/tests/models.test.js` | 9 |
| Seed data | `server/tests/seed.test.js` | 4 |

### Planned

| Area | What is checked | Requirement |
|---|---|---|
| Authentication | A correct login gives a token and logout revokes it; a wrong password and an unknown email give the same `401`; a missing, invalid, expired or revoked token → `401` | Security |
| Sensitive data | No response contains `passwordHash`, `passwordSalt` or a token hash | Security |
| Roles | An analyst who tries an admin operation → `403` | AC-4.4 |
| Dataset visibility | Analysts can list and query only `ready` datasets | INV-3, AC-1.1, AC-4.5 |
| Dataset states | Allowed transitions work; others → `409` and the state does not change | INV-5, AC-4.2, AC-4.3 |
| Saved analyses | Another user's analysis → `404` for reading, changing and deleting | INV-4, AC-2.6 |
| Saving an analysis | An empty name → `400`; a name the same user already has → `409`; two users can use the same name | AC-2.4 |
| Filters and sorting | Each filter, and several together, return only matching sales; sorting by date, amount and quantity in both directions; default page size 25 | AC-1.2, AC-1.3, AC-1.4 |
| Invalid input | Unknown or repeated parameter, unknown sort field, wrong date, limit over 100 → `400` | AC-1.6 |
| Pagination | All pages together contain every matching sale exactly once; a page past the end is an empty list with `200` | INV-2, AC-1.5 |
| Aggregations | Correct totals, averages and counts; active filters are respected | AC-2.1, AC-2.2 |
| CSV export | `format=csv` gives the same values as the JSON response | AC-3.1 |
| `/series` | All sales of the dataset, in the documented order; all arrays have the same length | WRK input |
| Exchange rate | Correct rate; timeout or provider error → `503` | AC-3.2, AC-3.3 |
| Import | A valid file makes the dataset `ready`; a missing file or an invalid row makes it `failed` and saves no sale; retry works | INV-6, section 5 |

## 3. Client tests

All client tests below are planned.

| Area | What is checked | Requirement |
|---|---|---|
| Sales table | One row for each sale received; a message when there are no sales | AC-1.7 |
| Filters | Choosing a value shows only matching sales; "All" shows them all again | AC-1.2 |
| Loading and errors | Loading message, error message, **Try again** button | AC-1.6, AC-1.7 |
| Login | Wrong password shows an error; a correct one opens the catalogue | — |
| Admin link | Visible to admins only | — |
| Saving an analysis | An empty name is rejected; reopening restores the settings | AC-2.4, AC-2.5 |
| Currency | If the rate is unavailable, amounts stay in RON and a message is shown | AC-3.3 |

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
- *Note: coverage tools are not covered by the course materials.*
- Coverage shows which code was run, not that it is correct, so the critical rules (INV-1 to INV-6)
  always have their own tests.

## 8. How to run the tests

| Command | What it runs | Status |
|---|---|---|
| `npm test` | Server tests | Available |
| `npm run test:client` | Client tests | Planned, M2 |
| `npm run coverage` | Server tests with the coverage report | Available |
| `npm run test:e2e` | End-to-end test | Planned, M3 |

All tests must pass before a pull request is merged.

## 9. Schedule

| Milestone | Tests |
|---|---|
| M2 | Server unit and integration tests, first client tests, initial coverage report, first DBP measurements, WRK measurements on the main thread |
| M3 | Remaining client tests, end-to-end test, WRK worker tests and measurements, load test, final coverage and gap analysis |

## 10. Results and gaps (M2 and M3)

Coverage results:

| Date | Statements | Branches |
|---|---:|---:|
| | | |

Insufficiently tested functionality:

| Functionality | What is not tested | Risk |
|---|---|---|
| | | |
