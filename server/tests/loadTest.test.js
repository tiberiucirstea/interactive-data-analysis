import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatResults, meetsObjectives, runLoadTest } from "../../scripts/load-test.js";
import { seed } from "../../scripts/seed.js";
import { createDatabase } from "../database.js";

// A stand-in for k6: it checks that the token it gets works, writes down what it was asked to run and
// writes a summary in the format of k6 --summary-export. The real k6 is only needed for npm run load.
function fakeK6({ log, exitCode = 0, analysisP95 = 12 }) {
  return `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "version") {
  console.log("k6 v0.0.0 (stand-in)");
  process.exit(0);
}
const env = Object.fromEntries(args.flatMap((arg, i) => (args[i - 1] === "-e" ? [arg.split("=")] : [])));
const summary = args.find((arg) => arg.startsWith("--summary-export=")).split("=")[1];
const tokens = process.env.LOAD_TOKENS.split(",");
const me = await fetch(env.BASE_URL + "/api/me", { headers: { authorization: "Bearer " + tokens[1] } });
appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  vus: env.VUS, duration: env.DURATION, tokens: tokens.length, me: me.status, workload: args.at(-1),
}) + "\\n");
writeFileSync(summary, JSON.stringify({ metrics: {
  "http_reqs{scenario:analysts}": { count: 120, rate: 1.5 },
  "http_req_duration{scenario:analysts}": { med: 8, "p(95)": 40, max: 90 },
  "http_req_failed{scenario:analysts}": { passes: 0, fails: 120, value: 0 },
  "http_req_duration{operation:sales}": { med: 9, "p(95)": 35, max: 80 },
  "http_req_duration{operation:aggregate}": { med: 20, "p(95)": 60, max: 90 },
  "http_req_duration{operation:analysis}": { med: 5, "p(95)": ${analysisP95}, max: 20 },
} }));
process.exit(${exitCode});
`;
}

// A seeded database file and a k6 stand-in in a temporary folder, removed after the test.
async function withLoadTest(options, run) {
  const folder = await mkdtemp(join(tmpdir(), "load-test-test-"));
  const storage = join(folder, "app.sqlite");
  const log = join(folder, "k6.log");
  const k6 = join(folder, "k6.mjs");
  try {
    const database = await createDatabase({ storage });
    try {
      await seed(database, { sales: 500 });
    } finally {
      await database.close();
    }
    await writeFile(k6, fakeK6({ log, ...options }));
    await chmod(k6, 0o755);
    const calls = async () => (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    await run({ storage, k6, calls, folder });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const quiet = { pause: 0, log: () => {} };

test("the load test runs each level with k6, logged in as both analysts, and reports the measurements", async () => {
  await withLoadTest({}, async ({ storage, k6, calls }) => {
    const { environment, levels } = await runLoadTest({ storage, k6, names: ["L1", "L2"], duration: "1s", ...quiet });

    const runs = await calls();
    assert.deepEqual(runs.map((run) => [run.vus, run.duration, run.tokens, run.me]), [["5", "1s", 2, 200], ["20", "1s", 2, 200]]);
    assert.ok(runs.every((run) => run.workload.endsWith(join("load", "workload.js"))));
    assert.match(environment.join("\n"), /k6 v0\.0\.0 \(stand-in\)/);
    assert.match(environment.join("\n"), /500 sales in dataset 1; 1s per level/);

    assert.deepEqual(levels.map((level) => [level.name, level.users, level.requests, level.p50, level.p95, level.errorRate]),
      [["L1", 5, 120, 8, 40, 0], ["L2", 20, 120, 8, 40, 0]]);
    assert.deepEqual(levels[0].operations, { sales: 35, aggregate: 60, analysis: 12 });
    for (const { server } of levels) {
      assert.ok(server.cpuAverage >= 0 && server.cpuMax >= 0 && server.rssMaxMb > 0 && server.loopDelayP99 >= 0);
    }
    assert.ok(levels.every(meetsObjectives));
    const table = formatResults(levels);
    assert.match(table, /\| L1 \| 5 \| 120 \| 1\.5 \| 8\.0 \| 40\.0 \| 0\.00% \|/);
    assert.match(table, /\| L2 \| 35\.0 \| 60\.0 \| 12\.0 \| yes \|/);
  });
});

test("a missed objective is a result; any other k6 failure stops the test", async () => {
  await withLoadTest({ exitCode: 99, analysisP95: 450 }, async ({ storage, k6 }) => {
    const { levels } = await runLoadTest({ storage, k6, names: ["L3"], duration: "1s", ...quiet });
    assert.equal(levels[0].users, 50);
    assert.equal(meetsObjectives(levels[0]), false);
    assert.match(formatResults(levels), /\| L3 \| 35\.0 \| 60\.0 \| 450\.0 \| no \|/);
  });
  await withLoadTest({ exitCode: 1 }, async ({ storage, k6 }) => {
    await assert.rejects(runLoadTest({ storage, k6, names: ["L1"], duration: "1s", ...quiet }),
      /k6 stopped with exit code 1 at level L1/);
  });
  assert.equal(meetsObjectives({ errorRate: 0.02, operations: { sales: 1, aggregate: 1, analysis: 1 } }), false);
});

test("without k6 or without a seeded database the load test says what to do", async () => {
  await withLoadTest({}, async ({ storage, k6, folder }) => {
    await assert.rejects(runLoadTest({ storage, k6: join(folder, "missing-k6"), names: ["L1"], duration: "1s", ...quiet }),
      /k6 was not found .*install it as the README says/);
    await assert.rejects(runLoadTest({ storage: join(folder, "none.sqlite"), k6, names: ["L1"], duration: "1s", ...quiet }),
      /No database at .*run npm run seed first/);
  });
});
