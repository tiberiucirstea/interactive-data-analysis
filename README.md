# Interactive Data Analysis

A web application for exploring the sales of an online shop: 100,000 seeded sales that analysts filter,
sort, page through, aggregate into charts, save as named analyses and export. Admins manage the datasets
and their import. A heavy computation in the browser, finding weeks with similar sales, runs in a Web Worker
so the page stays responsive.

![The Explore page: filters and the list of sales](docs/images/explore.png)

![The chart of the total amount by month, with the Save analysis and export buttons](docs/images/chart.png)

## Features

- **Two roles:** analysts explore the data; admins also create datasets, import their sales, archive and
  restore them. The server checks the role and the owner on every request.
- **Explore:** filters by date, category, product and city; sorting and pages computed by the server.
- **Charts:** total amount, average sale amount or number of sales, by month, category, city or product,
  drawn as bars or a line, with the same values in a table.
- **Saved analyses:** save the filters and the chart under a name, then open, rename or delete them.
- **Export** of the chart result as CSV or JSON, and amounts in RON or EUR with the daily rate of the
  National Bank of Romania.
- **Weeks with similar sales:** the same computation on the main thread and in a Web Worker, with
  progress, Cancel and the measured times of each run.

Built with React + Vite, Express, Sequelize and SQLite, in JavaScript (ECMAScript modules).

## Requirements

- Node.js 22 (22.13 or newer), 24 or 26. Tested with Node.js 22 and 26.
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/), only for the load test.

## Getting started

```sh
npm install
cp .env.example .env   # optional: change the port or the database file
npm run seed           # creates data/app.sqlite with 100,000 sales and prints the demo users
```

`npm run seed` deletes and recreates the database each time. `SEED_SALES=20000 npm run seed` creates
another number of sales.

## Run

Start each part in its own terminal:

```sh
npm start      # API server on http://127.0.0.1:3000 (check: /health)
npm run dev    # web page on http://localhost:5173
```

## Production

The server also serves the built page, so one process runs the whole application:

```sh
npm run build   # builds the page into client/dist/
npm start       # page and API on http://127.0.0.1:3000
```

Run `npm run build` again after changing the client, then restart the server. Without `client/dist/`,
`npm start` serves only the API.

## Demo

Run `npm run seed`, `npm run build` and `npm start`, then open http://127.0.0.1:3000. The demo users are
`ana@example.test` and `mihai@example.test` (analysts) and `admin@example.test` (admin), with the password
that `npm run seed` prints.

1. **Analyst:** log in as `ana@example.test`. The catalogue shows only the `ready` dataset; open
   "Online shop sales 2024-2025".
2. Choose a city and a category, sort by amount and move between pages. The filters and the page are
   kept in the address.
3. In **Chart**, show the total amount by month as a line, then group by city. Switch **Currency** to
   EUR: the amounts of the page change and the rate and its date are shown.
4. **Export CSV** and **Export JSON** download the chart result. **Save analysis** saves the filters and
   the chart; open it again from **My analyses**, then rename or delete it.
5. **Weeks with similar sales:** press **Run on main thread**. The moving dot stops and the page does not
   react for a few seconds (about 2 s on a recent laptop). Press **Run in Web Worker**: the dot keeps moving, the progress grows and
   **Cancel** stops the run. Both versions give the same weeks; the table under them shows the times of
   each run.
6. **Admin:** log out and log in as `admin@example.test`. In **Admin**, the draft dataset "Online shop
   sales 2026" can only be imported: **Start import** reads `data/imports/2.csv` and makes it `ready`
   with 1,000 sales. Then **Archive** and **Restore** it. Analysts see a dataset only while it is `ready`.
7. **Permissions:** an analyst who opens `/admin` is sent back to the catalogue, and the server answers
   `403` to an analyst's dataset changes and `404` for another user's saved analysis
   (`server/tests/lifecycle.test.js`, `server/tests/analyses.test.js`).

The evidence for the two packages: `npm run measure:dbp` (query plans and times, `docs/packages/dbp.md`)
and the measurements in `docs/packages/wrk.md`.

## Tests

```sh
npm test            # server tests
npm run test:client # client tests
npm run coverage    # server tests with the coverage report (statements and branches)
npm run test:e2e    # end-to-end test in a real browser
```

Before the first end-to-end test, install its browser once: `npx playwright install chromium`.

## Measurements

```sh
npm run measure:dbp                       # query times, answer sizes, memory and plans on data/app.sqlite (run npm run seed first)
npm run measure:dbp -- --without-indexes  # the same on a temporary copy without the indexes on sales
```

## Load test

The load test uses [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/), a separate program
(not an npm package). On macOS: `brew install k6`.

```sh
npm run load                               # 5, 20 and 50 users (L1–L3), 2 minutes each, about 7 minutes
npm run load -- --level L2 --duration 30s  # one level, shorter
```

Run `npm run seed` first. The script starts the API itself on a free port, so `npm start` is not needed,
and prints a table of results. The workload and the results are described in [docs/capacity.md](docs/capacity.md).

## Documentation

- [Requirements](docs/requirements.md)
- [Architecture](docs/architecture.md)
- [Architecture decisions](docs/adr/)
- [User interface](docs/ui.md)
- [Testing](docs/testing.md)
- [Capacity](docs/capacity.md)
- [DBP package](docs/packages/dbp.md)
- [WRK package](docs/packages/wrk.md)
- [AI usage](docs/ai-usage.md)
