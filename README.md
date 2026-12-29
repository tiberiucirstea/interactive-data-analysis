# Interactive Data Analysis

A full-stack web application for exploring large datasets, computing indicators and building interactive charts.

🚧 **Status:** work in progress

## Requirements

- Node.js 24 LTS

## Getting started

```sh
npm install
cp .env.example .env   # optional: change the port or the database file
npm run seed           # creates data/app.sqlite with 100,000 sales and prints the demo users
```

`npm run seed` deletes and recreates the database each time.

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

## Tests

```sh
npm test           # server tests
npm run test:client # client tests
npm run coverage   # server tests with the coverage report (statements and branches)
npm run test:e2e   # end-to-end test in a real browser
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
- [UI sketches](docs/ui.md)
- [Test plan](docs/testing.md)
- [Capacity](docs/capacity.md)
- [DBP package](docs/packages/dbp.md)
- [WRK package](docs/packages/wrk.md)
