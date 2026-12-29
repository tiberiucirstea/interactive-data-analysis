# Architecture

> Status: **M3** — schema, API, integration contracts and production mode, as implemented.
> Based on `docs/requirements.md`.

## 1. Overview

```
┌──────────────────────── Browser ────────────────────────┐
│  React + Vite SPA (client/)                              │
│   pages · components · api adapter (fetch)               │
│   compute/ (pure functions) ◀──▶ workers/ (Web Worker)   │
└───────────────┬──────────────────────────────────────────┘
                │ HTTP/JSON  /api/*   (Vite proxy in development)
┌───────────────▼──────────────────────────────────────────┐
│  Express API (server/)                                   │
│   middleware: json, authenticate, requireRole, errors    │
│   routes ──▶ services (rules, queries) ──▶ models        │
│                         │                                │
│                         └──▶ external/ exchange rates ───┼──▶ real service or local simulator
└───────────────┬──────────────────────────────────────────┘
                │ Sequelize (parameterized queries)
┌───────────────▼──────────────┐
│  SQLite  (data/app.sqlite)   │
└──────────────────────────────┘
```

- **Development:** `npm start` runs the API on port 3000; `npm run dev` runs Vite, which proxies `/api` to the API.
- **Production:** `npm run build` builds the SPA; Express serves the built files and the API from the same origin.
- **Layering:** routes (`server/routes/`) handle HTTP only (parse, validate, respond); services
  (`server/services/`) hold business rules and queries; models (`server/models/`) define tables and
  constraints. Routes never build SQL; services never touch `req`/`res`.

## 2. Data model

### Entity relationships

```
User 1 ───< AuthToken
User 1 ───< SavedAnalysis >─── 1 Dataset
Dataset 1 ───< Sale >─── 1 Product >─── 1 Category
```

### Tables

Rules are enforced twice: Sequelize validators reject bad values before SQL is sent, and
SQLite constraints (`NOT NULL`, `UNIQUE`, foreign keys, `CHECK`) protect the data even from direct SQL.

**users**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK, autoincrement |
| email | STRING | NOT NULL, UNIQUE |
| displayName | STRING | NOT NULL |
| passwordSalt | STRING | NOT NULL (random, per user) |
| passwordHash | STRING | NOT NULL (scrypt, hex) |
| role | TEXT | NOT NULL, default `analyst`, CHECK one of `analyst`, `admin` |
| enabled | BOOLEAN | NOT NULL, default `true` |

**auth_tokens**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| userId | INTEGER | NOT NULL, FK → users.id, ON DELETE CASCADE |
| tokenHash | STRING(64) | NOT NULL, UNIQUE (SHA-256 of the raw token) |
| expiresAt | DATE | NOT NULL |
| revokedAt | DATE | NULL |

**datasets**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| name | STRING | NOT NULL, UNIQUE |
| description | TEXT | NOT NULL, default `""` |
| status | TEXT | NOT NULL, default `draft`, CHECK one of `draft`, `importing`, `ready`, `failed`, `archived` |
| createdAt / updatedAt | DATE | NOT NULL |

**categories**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| name | STRING | NOT NULL, UNIQUE |

**products**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| name | STRING | NOT NULL |
| categoryId | INTEGER | NOT NULL, FK → categories.id |
| unitPrice | DECIMAL(10,2) | NOT NULL, CHECK `unitPrice > 0` |

**sales** (≥ 100,000 rows)

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| datasetId | INTEGER | NOT NULL, FK → datasets.id |
| productId | INTEGER | NOT NULL, FK → products.id |
| city | STRING | NOT NULL |
| soldAt | DATEONLY | NOT NULL |
| quantity | INTEGER | NOT NULL, CHECK `quantity >= 1` |
| amount | DECIMAL(12,2) | NOT NULL, CHECK `amount > 0` (RON) |

**saved_analyses**

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| ownerId | INTEGER | NOT NULL, FK → users.id, ON DELETE CASCADE |
| datasetId | INTEGER | NOT NULL, FK → datasets.id |
| name | STRING | NOT NULL; UNIQUE (`ownerId`, `name`) |
| config | JSON | NOT NULL (filters, groupBy, indicator, chartType, currency) |
| createdAt / updatedAt | DATE | NOT NULL |

### Indexes

- Primary keys and the unique constraints above.
- Three indexes on `sales`, chosen from measurements (`docs/packages/dbp.md`,
  `docs/adr/001-sales-indexes.md`): (`datasetId`, `soldAt`), (`datasetId`, `city`, `soldAt`, `amount`)
  and (`datasetId`, `productId`, `soldAt`, `amount`).
- The seed and every import run `ANALYZE` at the end, so the SQLite query planner knows how many rows
  each value has.

### Seed data

`npm run seed` (`scripts/seed.js`) **recreates** the database and fills it, with a fixed random seed:
1 admin and 2 analysts (`admin@example.test`, `ana@example.test`, `mihai@example.test`; demo password
for local use only), 5 categories, 200 products, 1 `ready` dataset with **100,000 sales**
(2024–2025, 8 cities, weekend/November/December peaks and seasonal categories), plus 1 `draft`
dataset for the lifecycle demo. `SEED_SALES` changes the number of sales. The seed also writes the
sample import file of the `draft` dataset, `data/imports/2.csv` (1,000 sales in 2026), with a separate
random sequence, so the file does not change the other sales.

## 3. API

### Conventions

- Base path `/api`, JSON bodies, UTF-8.
- Public IDs are strings in responses; ORM metadata is never exposed.
- **Success:** `{ "data": ... }`. **Lists:** `{ "data": [...], "meta": { "total", "offset", "limit" } }`.
- **Errors:** `{ "error": { "code": "snake_case_code", "message": "Human-readable text" } }`.

| Status | When |
|---|---|
| 400 | Invalid JSON, invalid or unknown parameters, validation failure |
| 401 | Missing, invalid, expired or revoked token (`WWW-Authenticate: Bearer`) |
| 403 | Authenticated, but the role is not allowed |
| 404 | Resource not found, or a saved analysis owned by someone else |
| 409 | Invalid dataset state transition, duplicate name |
| 413 | Request body larger than 16 kB |
| 503 | Exchange-rate service unavailable |
| 500 | Unexpected error (no internal details in the body) |

### Endpoints

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/health` | public | Liveness check. |
| POST | `/api/tokens` | public | Log in with `{ email, password }` → `201 { data: { token, tokenType, expiresAt } }`. |
| DELETE | `/api/tokens/current` | any user | Log out (revoke the presented token) → `204`. |
| GET | `/api/me` | any user | Current user `{ id, email, displayName, role }`. |
| GET | `/api/datasets` | analyst, admin | Catalogue, sorted by name, with `limit` (1–100, default 25) and `offset`. Analysts get `ready` only; `?status=` filters further (for an analyst, any other status gives an empty list). |
| GET | `/api/datasets/:id` | analyst, admin | One dataset (analyst: `ready` only, otherwise `404`). |
| POST | `/api/datasets` | admin | Create a dataset `{ name, description }` → `201`, status `draft`; a name already used → `409 duplicate_name`. |
| POST | `/api/datasets/:id/transitions` | admin | `{ action: "start_import" \| "retry" \| "archive" \| "restore" }` → the dataset in its new state, or `409 invalid_transition`. See *Dataset lifecycle and import*. |
| GET | `/api/datasets/:id/facets` | analyst, admin | Values for the filter controls: the categories, products, cities and date range found in the dataset. |
| GET | `/api/datasets/:id/sales` | analyst, admin | Filtered, sorted, paginated sales (see below). |
| GET | `/api/datasets/:id/aggregates` | analyst, admin | Indicator grouped by a dimension; `?format=csv` downloads the same groups as a CSV file. |
| GET | `/api/datasets/:id/series` | analyst, admin | Compact column arrays (`soldAt`, `productId`, `city`, `amount`) of all sales in the dataset, for the client computation (WRK). |
| GET | `/api/analyses` | analyst, admin | The caller's own saved analyses, sorted by name, with `limit` (1–100, default 25) and `offset`. |
| POST | `/api/analyses` | analyst, admin | Save `{ name, datasetId, config }` → `201` with a `Location` header. |
| GET | `/api/analyses/:id` | owner | One saved analysis (`404` if not the owner). |
| PATCH | `/api/analyses/:id` | owner | Change `name`, `config` or both. |
| DELETE | `/api/analyses/:id` | owner | Delete → `204`. |
| GET | `/api/exchange-rates/latest` | analyst, admin | `?base=RON&quote=EUR` (the defaults; `EUR` → `RON` also works) → `{ data: { base, quote, rate, date } }` or `503`. |

### Representations

**Dataset** (`GET /api/datasets/:id` and the items of `GET /api/datasets`):

```json
{ "id": "1", "name": "Online shop sales 2024-2025", "description": "Synthetic sales of an online shop…",
  "status": "ready", "createdAt": "2026-12-27T10:00:00.000Z", "updatedAt": "2026-12-27T10:00:00.000Z" }
```

**Sale** (items of `GET /api/datasets/:id/sales`) — agreed with the frontend:

```json
{ "id": "1", "soldAt": "2025-05-03", "product": "Phone", "category": "Electronics",
  "city": "București", "quantity": 2, "amount": 4000 }
```

`product` and `category` are names, loaded with the sale in the same query (join, no N+1).
`amount` is in RON.

**Facets** (`GET /api/datasets/:id/facets`) — values for the filter controls, taken from the sales
of the dataset (a category or product without sales in it is not listed):

```json
{
  "data": {
    "categories": [{ "id": "2", "name": "Books" }],
    "products":   [{ "id": "65", "name": "Atlas Basic", "categoryId": "2" }],
    "cities":     ["Brașov", "București"],
    "dateRange":  { "from": "2024-01-01", "to": "2025-12-31" }
  }
}
```

Lists are sorted by name; `dateRange` is `null` when the dataset has no sales.

**Aggregates** (`GET /api/datasets/:id/aggregates`) — one entry per group:

```json
{
  "data": [{ "key": "2", "label": "Books", "value": 2074281.88 }],
  "meta": { "indicator": "sum", "groupBy": "category" }
}
```

- `key` identifies the group: the month (`YYYY-MM`), the category or product id, or the city.
  `label` is the text to show: the month, the category or product name, or the city.
- `value` is in RON rounded to 2 decimals for `sum` and `avg`, and a whole number for `count`.
- Months are in date order; the other groupings are in alphabetical order.
- `format=csv` sends the same groups as a file download (`text/csv`, `Content-Disposition: attachment`),
  with two columns named after the grouping and the indicator, for example `city,sum`. The file starts
  with a UTF-8 byte order mark, so spreadsheet programs show the Romanian letters correctly, and text
  that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a `'` in front, so it is never
  run as a formula.

**Series** (`GET /api/datasets/:id/series`) — input of the WRK computation, which finds weeks with
similar sales by comparing how much of each product was sold in each city (details in
`docs/packages/wrk.md`):

```json
{
  "data": {
    "soldAt":    ["2024-01-01", "2024-01-01", "2024-01-02"],
    "productId": [12, 40, 12],
    "city":      ["București", "Iași", "București"],
    "amount":    [250, 99.9, 500]
  },
  "meta": { "count": 3 }
}
```

- All sales of the dataset, as four parallel arrays (index `i` in each array is the same sale),
  ordered by `soldAt`, then `id`. Column arrays are much smaller than an array of objects.
- The server selects only these four columns as raw rows. This endpoint returns the whole dataset
  by design (the client computation needs every sale); its size and timing are measured and the
  limit is documented (possible improvement: streaming or a pre-aggregated day × product table).

**Saved analysis** (`GET /api/analyses/:id` and the items of `GET /api/analyses`):

```json
{
  "id": "4", "name": "Iași, first half", "datasetId": "1",
  "config": {
    "filters": { "from": "2025-01-01", "to": "2025-06-30", "city": "Iași" },
    "indicator": "sum", "groupBy": "month", "chartType": "bar", "currency": "RON"
  },
  "createdAt": "2026-12-28T10:00:00.000Z", "updatedAt": "2026-12-28T10:00:00.000Z"
}
```

- `config` holds the settings of the chart; all five fields are required.
  `filters` may be empty (`{}`) and takes the same names and values as the query parameters of
  `/aggregates`, written as texts (`"categoryId": "2"`), so the page can put them straight into a request.
  `indicator` and `groupBy` take the same values as there, `chartType` is `bar` or `line`, and
  `currency` is `RON` or `EUR`.
- `name` is trimmed, 1–100 characters, and unique for each user: a name the same user already has
  gives `409 duplicate_name`, while two users can use the same name (AC-2.4).
- `datasetId` must be a dataset the caller can open (for an analyst, a `ready` one); otherwise
  `400 validation_failed`. The dataset of an analysis cannot be changed. If the dataset is archived
  later, the analysis stays in the list, but its dataset answers `404` until it is restored.
- `PATCH` replaces the whole `config` when it is sent.
- Unknown fields, here and inside `config` and `filters`, give `400 validation_failed` with a message
  that names the field, e.g. `config.currency must be one of: RON, EUR`.
- An analysis of another user, even for an admin, gives the same `404 not_found` as one that does not
  exist, so the server does not reveal that it exists (INV-4, AC-2.6).

### Query parameters

**`GET /api/datasets/:id/sales`**

| Parameter | Values | Default |
|---|---|---|
| `from`, `to` | `YYYY-MM-DD` | none |
| `categoryId`, `productId` | positive integer | none |
| `city` | one of the facet values | none |
| `sort` | `soldAt` \| `amount` \| `quantity` | `soldAt` |
| `order` | `asc` \| `desc` | `desc` |
| `limit` | 1–100 | 25 |
| `offset` | ≥ 0 | 0 |

**`GET /api/datasets/:id/aggregates`** — the same five filters, plus:

| Parameter | Values | Default |
|---|---|---|
| `indicator` | `sum` \| `avg` \| `count` | `sum` |
| `groupBy` | `month` \| `category` \| `city` \| `product` | `month` |
| `format` | `json` \| `csv` | `json` |

Rules: unknown or repeated parameters → `400 validation_failed`, with a message that names the
parameter; sort columns come from an **allowlist** (never from raw input); `id` is always the last
sort key, so equal values never move between pages (INV-2); filtering and aggregation run in SQL,
never by loading all rows into memory (DBP).
A page past the end is an empty list with `200`, not `404`.
`/facets` and `/series` take no parameters. A dataset that does not exist, and one the caller may not
see (an analyst asking for a dataset that is not `ready`), both return `404 not_found`.

### Dataset lifecycle and import

| Action | From | To |
|---|---|---|
| `start_import` | `draft` | `importing`, then `ready` or `failed` |
| `retry` | `failed` | `importing`, then `ready` or `failed` |
| `archive` | `ready` | `archived` |
| `restore` | `archived` | `ready` |

- The state is checked and changed by one SQL statement
  (`UPDATE datasets SET status = 'importing' WHERE id = ? AND status = 'draft'`); if no row changes,
  the answer is `409 invalid_transition` and nothing else happens. So two requests at the same time
  cannot both start an import (INV-5).
- `start_import` and `retry` run the import in the same request. The file is
  `data/imports/<dataset id>.csv`, UTF-8, with the header `soldAt,productId,city,quantity,amount` and
  one sale per line; values are separated by commas and are not quoted.
- Every line is checked before anything is saved (INV-6). Then all sales and the change to `ready`
  are saved in one transaction. After any problem no sale is saved and the dataset becomes `failed`.
- After a successful import the server runs `ANALYZE` (see *Indexes*), so the query planner also
  counts the new sales.
- The answer is the dataset in its new state, plus how the import ended:
  `"meta": { "importedSales": 1000 }` or `"meta": { "importError": "Line 3: amount must be a number greater than 0, with at most 2 decimals" }`.
  Errors that are not about the file (disk, database) are reported only as "The sales could not be saved".
- If the server stops during an import, the dataset stays `importing`; this is a known limitation.

## 4. Authentication and authorization

- Passwords hashed with **scrypt**; login gives the same `401 invalid_credentials` for an unknown email
  or a wrong password.
- Login issues a random 32-byte token (base64url); the database stores only its **SHA-256 hash**,
  the user, the expiry (1 hour) and the revocation time. No JWT, no cookies.
- Every protected request sends `Authorization: Bearer <token>`. The `authenticate` middleware loads the
  token and the **current** user and role on each request; `requireRole(...)` checks the role.
- Object-level checks: saved analyses are always queried with `ownerId = principal.id` (INV-4);
  analysts' dataset queries always include `status = 'ready'` (INV-3).
- The SPA keeps the token **in memory** only (not in `localStorage`).
- **CORS:** not enabled — in development the Vite proxy makes requests same-origin, in production
  Express serves the SPA from `client/dist/` on the same address. Every `GET` address without a file
  extension that is not under `/api` gets `index.html`, so the page's own addresses (`/datasets/1`)
  work after a reload; unknown `/api` addresses and missing files stay `404`.
- **Errors:** central handler, no stack traces or secrets in responses or logs.
- **Secrets:** the settings are read from `.env`, which Git ignores; `.env.example` has no real values.
  The demo password of the seeded users is for local use only.
- **Input and queries:** every parameter and body is checked on the server, unknown fields are refused,
  sort columns and groupings come from fixed lists, and Sequelize sends the values as parameters, never
  inside the SQL text. `server/tests/sensitiveData.test.js` checks that no answer contains a password
  hash, a salt or a token hash.
- **Dependencies:** `npm audit` still reports advisories that `npm audit fix` does not remove: `tar`
  (through `sqlite3`, used only while the package is installed), `uuid` (through `sequelize`, which
  calls only `v1` and `v4`, not the affected `v3`, `v5` and `v6`) and `glob`/`minimatch` (through `c8`, used only for
  the coverage report). `npm audit fix --force` would install much older `sequelize` and `c8`, so it
  is not used.

## 5. External integration — exchange rates

- **Provider:** the official rates of the National Bank of Romania (BNR), served as JSON by
  [Frankfurter](https://frankfurter.dev/providers/bnr/), with no API key. BNR publishes one rate each
  working day.
- **Contract:** `GET https://api.frankfurter.dev/v2/providers/bnr/rate/ron/eur` →
  `{ "date": "2026-12-24", "base": "RON", "quote": "EUR", "rate": 0.18695 }`.
  The address can be changed with `EXCHANGE_RATES_URL` (without the `/ron/eur` part).
- `server/external/exchangeRates.js` asks the provider with a **2-second timeout** and no retry.
  The answer is used only if it is JSON with the requested `base` and `quote`, a `rate` greater than 0
  and a `date` in the form `YYYY-MM-DD`.
- A good rate is kept in memory for **one day**, so the provider is asked about once a day for each
  pair. A failure is never kept: the next request asks the provider again.
- On a timeout, an error status, a malformed answer or no connection, the endpoint returns
  `503 rate_unavailable`; the UI keeps showing RON (UW-3, AC-3.3).
- A **local simulator** (`server/external/rateSimulator.js`) with the same contract is used by the
  tests, which never use the network. Its modes are `ok`, `timeout` (never answers), `error`
  (answers `500`) and `malformed` (answers with a body that is not JSON).

## 6. Decisions

- **Pagination:** offset/limit with a stable order; cursor pagination was measured and not adopted
  (`docs/adr/001-sales-indexes.md`).
- **Category filter:** joins `sales → products`; a copy of `categoryId` in `sales` is not needed
  (`docs/adr/001-sales-indexes.md`).
- **Charts:** drawn by the client as plain SVG in React components, without a chart library. We
  need only bar and line charts of an aggregation result, which has one value per month, category,
  city or product, so a library would add a dependency without adding anything we use. The table
  under the chart (AC-2.3) shows the same values as text.
