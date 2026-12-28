# Requirements

> Status: **M2** — agreed by Tibi and Raluca. The server implements all of it; the pages for UW-2,
> UW-3 and UW-4 are built in M3.
> Source: project specification (Draft v2.0) — general specification, architectural packages, topic 8 sheet.

## 1. Purpose and scope

Interactive Data Analysis is a web application in which users explore large sales datasets of an
online shop, compute indicators (sums, averages, counts) and build charts. Users can save their
analyses and export results. Administrators manage which datasets are available.

**In scope:** dataset catalogue, filtering, sorting, pagination, aggregation, charts, saved analyses,
export, currency conversion, dataset lifecycle management, authentication and roles.

**Out of scope:** uploading arbitrary user files, real-time collaboration, payments, multi-tenancy,
offline mode.

## 2. Actors and roles

| Role | Description |
|---|---|
| **Guest** | Not authenticated. Can only open the login page. |
| **Analyst** | Ordinary user. Explores `ready` datasets, builds charts, saves and exports analyses. |
| **Admin** | Privileged user. Everything an analyst can do, plus managing datasets and their lifecycle. |

### Permission matrix

| Operation | Guest | Analyst | Admin |
|---|:---:|:---:|:---:|
| Log in / log out | ✓ | ✓ | ✓ |
| List and open `ready` datasets | – | ✓ | ✓ |
| See `draft`, `importing`, `failed`, `archived` datasets | – | – | ✓ |
| Query sales (filter, sort, paginate, aggregate) | – | ✓ (`ready` only) | ✓ |
| Create / update / delete **own** saved analyses | – | ✓ | ✓ |
| Read or change **another user's** saved analysis | – | – | – |
| Export results | – | ✓ | ✓ |
| Create a dataset, change its state | – | – | ✓ |

All permissions are checked **on the server** for every request; hiding buttons in the UI is not protection.

## 3. Domain entities

| Entity | Main fields | Notes |
|---|---|---|
| `User` | id, email (unique), passwordHash, role (`analyst` \| `admin`) | Password stored only as a hash. |
| `Dataset` | id, name (unique), description, status, createdAt | Status follows the lifecycle in section 5. |
| `Category` | id, name (unique) | E.g. Electronics, Books, Clothing, Home, Sport. |
| `Product` | id, name, categoryId → Category, unitPrice | `unitPrice > 0`. |
| `Sale` | id, datasetId → Dataset, productId → Product, city, soldAt, quantity, amount | ≥ 100,000 rows; `quantity ≥ 1`, `amount > 0`. |
| `SavedAnalysis` | id, ownerId → User, datasetId → Dataset, name, config (filters, grouping, indicator, chart type, currency), createdAt, updatedAt | Belongs to exactly one user. |

The detailed schema and constraints are in `docs/architecture.md`.

## 4. User workflows and acceptance criteria

### UW-1 — Explore a dataset (Analyst)

The analyst opens the catalogue, picks a dataset and browses its sales with filters, sorting and pagination.

- **AC-1.1** The catalogue lists only `ready` datasets for an analyst.
- **AC-1.2** The analyst can filter sales by date range, category, product and city; filters can be combined.
- **AC-1.3** The analyst can sort by date, amount or quantity, ascending or descending.
- **AC-1.4** Results are paginated on the server (default page size 25, maximum 100); the response
  includes the total number of matching rows.
- **AC-1.5** Walking through all pages with fixed filters returns every matching sale exactly once (INV-2).
- **AC-1.6** Invalid parameters (unknown sort field, page size > 100, malformed date) return `400`
  with a consistent error body; the UI shows the error.
- **AC-1.7** While data loads, the UI shows a loading state; an empty result shows an empty state.

### UW-2 — Build, save and reopen an analysis (Analyst)

The analyst chooses an indicator and a grouping, sees the result as a chart and saves the configuration.

- **AC-2.1** Indicators: total amount, average sale amount, number of sales. Groupings: month, category, city, product.
- **AC-2.2** Aggregation respects the active filters.
- **AC-2.3** The result is shown as a chart (bar or line) and as a table.
- **AC-2.4** The analyst can save the configuration under a name; names must be non-empty and unique per user.
- **AC-2.5** The analyst sees only their own saved analyses and can reopen, rename or delete them.
- **AC-2.6** Requesting another user's analysis returns `404` (the server does not reveal that it exists).
- **AC-2.7** The client-side indicator computation gives the same result in the Web Worker and on the
  main thread (INV-1).

### UW-3 — Export results in a chosen currency (Analyst)

- **AC-3.1** The analyst can export the current aggregation result as CSV and as JSON.
- **AC-3.2** The analyst can show amounts in RON (stored currency) or EUR, using an exchange rate
  from the external exchange-rate service.
- **AC-3.3** If the exchange-rate service is unavailable or times out, the app keeps working in RON and
  shows a clear message; no wrong conversion is displayed.

### UW-4 — Manage a dataset's lifecycle (Admin)

- **AC-4.1** The admin can create a dataset (status `draft`).
- **AC-4.2** The admin can move a dataset only along the allowed transitions (section 5).
- **AC-4.3** An invalid transition returns `409 Conflict` and the state does not change.
- **AC-4.4** An analyst trying any lifecycle operation receives `403 Forbidden`.
- **AC-4.5** Analysts see a dataset only while it is `ready`.

## 5. Multistate workflow — dataset lifecycle

```
draft ──▶ importing ──▶ ready ◀──▶ archived
            ▲     │
      retry │     │ import error
            │     ▼
            failed
```

| From | To | Action | Actor | Preconditions |
|---|---|---|---|---|
| `draft` | `importing` | start import | Admin | Dataset has a name. |
| `importing` | `ready` | import succeeded | System | All rows passed validation. |
| `importing` | `failed` | import failed | System | At least one validation or storage error. |
| `failed` | `importing` | retry import | Admin | — |
| `ready` | `archived` | archive | Admin | — |
| `archived` | `ready` | restore | Admin | — |

Any other transition is rejected by the server. The current state is stored in the database and
checked inside the same operation that changes it.

### What import does

The import loads sales from a CSV file that is already on the server. Files are not uploaded from
the browser.

- The file is `data/imports/<dataset id>.csv`, with the columns `soldAt`, `productId`, `city`,
  `quantity` and `amount`. The seed writes a sample file for the `draft` dataset.
- **start import** and **retry import** put the dataset in `importing`, read the file and check every
  row: a valid date, an existing product, a non-empty city, `quantity ≥ 1` and `amount > 0` (INV-6).
- If every row is valid, all rows are saved in one transaction and the dataset becomes `ready`.
- If the file is missing or any row is invalid, no row is saved and the dataset becomes `failed`.
  The response says why, for example the first invalid row. After the file is fixed, the admin can
  retry.

## 6. Business rules and invariants

| ID | Rule | Enforced where |
|---|---|---|
| **INV-1** | An indicator computation returns the same result in a Web Worker and on the main thread. | Shared pure functions + tests. |
| **INV-2** | Server-side filtering and pagination never lose or duplicate records, assuming the data does not change while paging. | Stable ordering with `id` as tie-breaker + tests. |
| **INV-3** | Analysts can query only `ready` datasets. | Server (query layer). |
| **INV-4** | A saved analysis can be read or changed only by its owner. | Server (object-level authorization). |
| **INV-5** | Dataset state changes follow only the allowed transitions. | Server. |
| **INV-6** | `quantity ≥ 1`, `amount > 0`, `unitPrice > 0`; every sale references an existing dataset and product. | Database constraints + server validation. |

## 7. Non-functional requirements and workload assumptions

The topic sheet fixes only the data volume; the other values are **our assumptions**, to be confirmed in `docs/capacity.md`.

- **Data volume:** ≥ 100,000 sales rows, generated by a reproducible seed script (fixed random seed).
- **Concurrent users (assumption):** 20 analysts.
- **Workload mix (assumption):** ~60% paginated sales queries, ~30% aggregations, ~10% saved-analysis operations.
- **Latency objectives (assumption):** p95 < 500 ms for a paginated query, p95 < 1 s for an aggregation, error rate < 1%.
- **Client computation:** expensive enough to block the UI visibly on the main thread (reference version).
- **Responsive UI:** usable on phone and desktop widths.

## 8. Security requirements

- Passwords stored only as hashes; no plaintext passwords anywhere.
- Secrets in `.env` (never committed); `.env.example` documents the variables.
- All input validated on the server; parameterized queries only.
- Authorization checked on every operation and every sensitive object (INV-3, INV-4).
- Error responses and logs never expose passwords, tokens or stack traces.
- CORS, token/cookie handling and error policy documented in `docs/architecture.md`.

## 9. External integration

- **Exchange-rate service** returning the RON→EUR rate.
- A local simulator with the same contract is used for tests and failure scenarios (timeout, error).
- The integration contract (request, response, errors, timeout) is documented in `docs/architecture.md`.

## 10. Open questions

None. Charts are drawn as plain SVG, without a chart library (decided in `docs/architecture.md`, §6).
