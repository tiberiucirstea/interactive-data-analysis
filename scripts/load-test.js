import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createApp } from "../server/app.js";
import { listen } from "../server/server.js";
import { DEMO_PASSWORD } from "./seed.js";

// The load test of docs/capacity.md. Starts the API (the same app as npm start) on a free port in this
// process, logs the two analysts in, runs load/workload.js with k6 at each level and measures the server
// process meanwhile. The logins happen before the measurements, which cover only the workload.
//   npm run load                                   L1, L2 and L3, 2 minutes each
//   npm run load -- --level L2 --duration 30s      one level, shorter
// k6 is a separate program (see README); K6=/path/to/k6 picks another copy than the one on PATH.

export const LEVELS = { L1: 5, L2: 20, L3: 50 };
const ANALYSTS = ["ana@example.test", "mihai@example.test"];
export const OBJECTIVES = { sales: 500, aggregate: 1000, analysis: 300, errorRate: 0.01 };
const K6 = process.env.K6 ?? "k6";
const WORKLOAD = fileURLToPath(new URL("../load/workload.js", import.meta.url));

// CPU time of the whole process (the event loop and the threads that run the SQLite queries), so it can
// be above 100% of one core. Memory is the resident set size. Event loop delay shows how long requests
// waited because the single JavaScript thread was busy.
function startMonitor() {
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const start = { cpu: process.cpuUsage(), time: performance.now() };
  let last = start;
  let cpuMax = 0;
  let rssMax = process.memoryUsage.rss();
  const cpuPercent = (from, to) =>
    (to.cpu.user + to.cpu.system - from.cpu.user - from.cpu.system) / 10 / (to.time - from.time);
  const timer = setInterval(() => {
    const now = { cpu: process.cpuUsage(), time: performance.now() };
    cpuMax = Math.max(cpuMax, cpuPercent(last, now));
    rssMax = Math.max(rssMax, process.memoryUsage.rss());
    last = now;
  }, 1000);
  return () => {
    clearInterval(timer);
    delay.disable();
    return {
      cpuAverage: cpuPercent(start, { cpu: process.cpuUsage(), time: performance.now() }),
      cpuMax,
      rssMaxMb: rssMax / 2 ** 20,
      loopDelayP99: delay.percentile(99) / 1e6,
    };
  };
}

// The tokens go in the environment of k6, not in its arguments, which other programs can see.
function runK6(k6, args, tokens) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, LOAD_TOKENS: tokens.join(",") };
    const child = spawn(k6, args, { env, stdio: ["ignore", "inherit", "inherit"] });
    child.once("error", reject);
    child.once("exit", resolve);
  });
}

// One level: k6 writes its summary to a file, read here. Exit code 99 means a threshold (an objective)
// was missed, which is a result, not a failure of the run.
async function runLevel({ k6, name, users, duration, base, tokens, summaryDir }) {
  const summaryFile = join(summaryDir, `${name}.json`);
  const stop = startMonitor();
  const code = await runK6(k6, [
    "run", "--quiet", "--no-usage-report", `--summary-export=${summaryFile}`,
    "-e", `BASE_URL=${base}`, "-e", `VUS=${users}`, "-e", `DURATION=${duration}`, WORKLOAD,
  ], tokens);
  const server = stop();
  if (code !== 0 && code !== 99) throw new Error(`k6 stopped with exit code ${code} at level ${name}`);
  const { metrics } = JSON.parse(await readFile(summaryFile, "utf8"));
  const p95 = (operation) => metrics[`http_req_duration{operation:${operation}}`]?.["p(95)"] ?? null;
  const times = metrics["http_req_duration{scenario:analysts}"];
  const requests = metrics["http_reqs{scenario:analysts}"];
  return {
    name, users, server,
    requestsPerSecond: requests.rate,
    requests: requests.count,
    p50: times.med,
    p95: times["p(95)"],
    errorRate: metrics["http_req_failed{scenario:analysts}"].value,
    operations: { sales: p95("sales"), aggregate: p95("aggregate"), analysis: p95("analysis") },
  };
}

async function logIn(base, email) {
  const response = await fetch(`${base}/api/tokens`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: DEMO_PASSWORD }),
  });
  if (response.status !== 201) throw new Error(`Login failed for ${email} (${response.status}): run npm run seed first`);
  return (await response.json()).data.token;
}

export function meetsObjectives(level) {
  return level.errorRate < OBJECTIVES.errorRate
    && Object.entries(level.operations).every(([operation, p95]) => p95 !== null && p95 < OBJECTIVES[operation]);
}

const ms = (value) => (value === null ? "–" : value.toFixed(1));

export function formatResults(levels) {
  const lines = [
    "| Level | Users | Requests | Requests/s | p50 (ms) | p95 (ms) | Errors | CPU avg / max | Memory max | Event loop delay p99 |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...levels.map((level) => `| ${level.name} | ${level.users} | ${level.requests} | ${level.requestsPerSecond.toFixed(1)} `
      + `| ${ms(level.p50)} | ${ms(level.p95)} | ${(level.errorRate * 100).toFixed(2)}% `
      + `| ${level.server.cpuAverage.toFixed(0)}% / ${level.server.cpuMax.toFixed(0)}% `
      + `| ${level.server.rssMaxMb.toFixed(0)} MB | ${level.server.loopDelayP99.toFixed(1)} ms |`),
    "",
    `| Level | Sales p95 (< ${OBJECTIVES.sales} ms) | Aggregations p95 (< ${OBJECTIVES.aggregate} ms) `
      + `| Saved analyses p95 (< ${OBJECTIVES.analysis} ms) | Objectives met |`,
    "|---|---|---|---|---|",
    ...levels.map((level) => `| ${level.name} | ${ms(level.operations.sales)} | ${ms(level.operations.aggregate)} `
      + `| ${ms(level.operations.analysis)} | ${meetsObjectives(level) ? "yes" : "no"} |`),
  ];
  return lines.join("\n");
}

// Runs the given levels one after another and returns the environment and the results of each level.
// k6 is the program to run (a stand-in in the tests); pause is the rest between levels, in milliseconds.
export async function runLoadTest({ storage, names, duration, k6 = K6, pause = 5000, log = console.log }) {
  const version = spawnSync(k6, ["version"], { encoding: "utf8" });
  if (version.error) throw new Error(`k6 was not found (${k6}): install it as the README says, then run again`);
  if (!existsSync(storage)) throw new Error(`No database at ${storage}: run npm run seed first`);

  const app = await createApp({ storage });
  const server = createServer(app);
  const summaryDir = await mkdtemp(join(tmpdir(), "load-test-"));
  try {
    const { models } = app.locals.database;
    const dataset = await models.Dataset.findOne({ where: { status: "ready" }, order: [["id", "ASC"]] });
    if (!dataset) throw new Error("No ready dataset: run npm run seed first");
    const sales = await models.Sale.count({ where: { datasetId: dataset.id } });
    const base = await listen(server);
    const tokens = await Promise.all(ANALYSTS.map((email) => logIn(base, email)));

    const levels = [];
    for (const name of names) {
      if (levels.length > 0) await wait(pause);
      log(`\n${name}: ${LEVELS[name]} virtual users for ${duration}...`);
      levels.push(await runLevel({ k6, name, users: LEVELS[name], duration, base, tokens, summaryDir }));
    }
    await Promise.all(tokens.map((token) => fetch(`${base}/api/tokens/current`, {
      method: "DELETE", headers: { authorization: `Bearer ${token}` },
    })));

    const cpu = cpus();
    const environment = [
      `${platform()} ${release()}, ${cpu[0]?.model ?? "unknown CPU"} × ${cpu.length}, ${Math.round(totalmem() / 2 ** 30)} GB RAM`,
      `Node.js ${process.version}, ${version.stdout.trim().split("\n")[0]}`,
      `${sales.toLocaleString("en-US")} sales in dataset ${dataset.id}; ${duration} per level; think time 1–3 s`,
    ];
    return { environment, levels };
  } finally {
    await rm(summaryDir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
    await app.locals.closeDatabase();
  }
}

async function main() {
  const { values } = parseArgs({ options: { level: { type: "string" }, duration: { type: "string", default: "2m" } } });
  const names = values.level ? [values.level] : Object.keys(LEVELS);
  const unknown = names.find((name) => !(name in LEVELS));
  if (unknown) throw new Error(`Unknown level ${unknown}: use ${Object.keys(LEVELS).join(", ")}`);
  const storage = process.env.SQLITE_STORAGE ?? fileURLToPath(new URL("../data/app.sqlite", import.meta.url));
  const { environment, levels } = await runLoadTest({ storage, names, duration: values.duration });
  console.log(["", "Environment", ...environment.map((line) => `- ${line}`), "", formatResults(levels)].join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
