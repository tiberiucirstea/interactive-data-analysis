# Capacity

> Status: **M3** — workload profile, load test with k6, results and capacity estimate.

## 1. Workload profile

The topic sheet fixes the data volume; the other values are **our assumptions**.

| Item | Value |
|---|---|
| Sales rows | ≥ 100,000 (seeded, fixed random seed) |
| Other data | 5 categories, 200 products, 8 cities, 2 datasets, 3 users |
| Concurrent users | 20 analysts (assumption) |
| Workload mix | 60% paginated sales queries · 30% aggregations · 10% saved-analysis operations |
| Think time | 1–3 s between requests per virtual user |

## 2. Service objectives (assumptions)

| Operation | p95 latency | Error rate |
|---|---|---|
| Paginated sales query | < 500 ms | < 1% |
| Aggregation | < 1 s | < 1% |
| Saved-analysis read/write | < 300 ms | < 1% |

## 3. Load test

- **Tool:** [k6](https://grafana.com/docs/k6/) 2.4.0. It is one program, so it adds no npm packages;
  its scripts are JavaScript, and its thresholds state the objectives of section 2 directly. Artillery,
  the other option, is an npm package: version 2.0.34 would add 471 packages (among them a browser
  engine) to the project for a test that sends plain HTTP requests.
- **Workload (`load/workload.js`):** each virtual user is one of the two analysts and repeats, with
  1–3 s of think time: a page of sales (60%: random sort, page 1–10, often a city, sometimes a
  category or a year), an aggregation (30%: random indicator and grouping, the same filters) or a
  saved analysis (10%: list, create, open and delete, so the database is the same after the test).
  Each user first waits 0–3 s. Without this, all users sent their first request at the same moment:
  in 10-second runs of L2 on the slower machine of section 4, that queue alone pushed the p95 of
  sales above 500 ms, while in normal use people do not click at the same millisecond.
- **Runner (`npm run load`, `scripts/load-test.js`):** starts the API (the same app as `npm start`) on
  a free port in its own process, logs the two analysts in before the measurements, then runs k6 at
  each level, one after another. Meanwhile it measures the server process every second:
  - **CPU:** time used by the whole process, including the threads that run the SQLite queries,
    so it can go above 100% of one core;
  - **memory:** resident set size;
  - **event loop delay:** how long a request waits because the single JavaScript thread is busy.
- k6's anonymous usage report is turned off (`--no-usage-report`).
- **Levels:**

| Level | Virtual users | Duration | Purpose |
|---|---|---|---|
| L1 | 5 | 2 min | Light load, reference values |
| L2 | 20 | 2 min | Target load from the profile |
| L3 | 50 | 2 min | Above target, to find where latency or errors grow |

- **Metrics:** throughput (requests/s), p50 and p95 latency, error rate, CPU and memory of the Node.js
  process. Requests/s are not compared between different machines.

## 4. Results

Environment: Tibi's laptop, macOS (Darwin 27.3), Apple M5 × 10, 16 GB RAM, Node.js 26.15.0, k6 2.4.0;
seeded database with 100,000 sales; k6 and the server on the same machine.

| Level | Users | Requests | Requests/s | p50 | p95 | Errors | CPU avg / max | Memory max | Event loop delay p99 |
|---|---|---|---|---|---|---|---|---|---|
| L1 | 5 | 381 | 3.1 | 11.4 ms | 76.5 ms | 0.00% | 6% / 19% | 474 MB | 11.3 ms |
| L2 | 20 | 1,546 | 12.6 | 11.0 ms | 68.6 ms | 0.00% | 20% / 34% | 61 MB | 11.6 ms |
| L3 | 50 | 3,893 | 31.7 | 8.6 ms | 66.5 ms | 0.00% | 35% / 50% | 73 MB | 18.0 ms |

p95 for each operation, against the objectives of section 2:

| Level | Sales (< 500 ms) | Aggregations (< 1 s) | Saved analyses (< 300 ms) | Objectives met |
|---|---|---|---|---|
| L1 | 81.4 ms | 78.0 ms | 5.0 ms | yes |
| L2 | 77.7 ms | 74.2 ms | 11.1 ms | yes |
| L3 | 75.3 ms | 73.3 ms | 27.7 ms | yes |

The same test on a slower machine (cloud virtual machine: Linux 6.18, Intel Xeon 2.10 GHz × 4,
16 GB RAM, Node.js 22.23.5). Its requests/s are not compared with the laptop's; it shows how the
server behaves closer to its limit:

| Level | Users | p95 | Sales p95 | Objectives met | CPU avg / max | Event loop delay p99 |
|---|---|---|---|---|---|---|
| L1 | 5 | 104.7 ms | 124.4 ms | yes | 8% / 26% | 10.7 ms |
| L2 | 20 | 134.7 ms | 142.5 ms | yes | 33% / 62% | 11.4 ms |
| L3 | 50 | 290.3 ms | 322.2 ms | yes | 70% / 102% | 91.7 ms |

## 5. Capacity estimate and bottleneck

- **Objectives:** met at every level on both machines, with no errors. On the laptop every p95 stays
  under 100 ms up to 50 users. L1 runs first, right after the server starts, so its slightly higher
  times are probably the warm-up.
- **Throughput** grows in step with the users (about 0.63 requests/s per user, set by the think time),
  so the server keeps up at all three levels.
- **Bottleneck: the single JavaScript thread.** On the laptop the CPU grows with the load (6%, 20%,
  35% of one core) and at L3 the event loop delay p99 starts to grow (from 11.6 ms to 18 ms). On the
  slower machine the same 50 users take 70% of one core, with peaks at 100%; the event loop delay p99
  reaches 92 ms and the p95 of sales 322 ms. Requests most likely wait for the thread that builds the
  queries, the result objects and the JSON; the SQLite queries themselves run on other threads. The
  burst described in section 3 points the same way: 20 requests sent at the same moment were answered
  roughly one after another.
- **Estimate:** on the laptop one core is fully used at about 31.7 / 0.35 ≈ 90 requests/s, about
  145 users with this workload. Latency grows quickly near that point, so the sustainable load is
  about **120 users** (6 times the target of 20); on the slower machine, about 60. Both are
  extrapolations from L3, not measured levels.
- **Logging in, which is not in the workload,** is the most expensive request. Each login computes
  scrypt with 128 MiB of memory in Node's thread pool, which has 4 threads shared with the SQLite
  queries. The 474 MB at L1 come mostly from the two logins just before the measurement; at L2 the
  process used 61 MB. Many logins at once would use a lot of memory and delay the other requests.
- **The series (`/series`) is not in the workload either.** It sends all 100,000 sales for the
  computation in the browser: on the slower machine, one call takes about 226 ms and 36 MB of memory
  (`docs/packages/dbp.md`, section 3, G). A user sends it at most once per visit of the Explore page,
  when they start the computation; many users starting it at the same moment would wait for each other.
