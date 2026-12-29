# AGENTS.md — Project brief for humans and AI assistants

Read this file before working on the repository. It describes what we are building, the
rules that come from the project specification, how the work is split, and how we use Git.
Everything in this repository (code, comments, docs, commit messages) is written in **English**.

## 1. What we are building

**Interactive Data Analysis** — the project for *Web Technologies* (academic year 2026–2027),
topic 8 "Interactive Data Analysis Platform". Team: **Tibi** and **Raluca**.

Source of truth: the project specification (Draft v2.0): general specification, architectural
challenge packages and the topic 8 sheet. This file summarizes them; if they disagree, the specification wins.

Users explore large datasets, compute indicators and build visualizations.
Our data domain is **sales of an online shop** (sales, products, categories, cities, dates).

Minimum functionality required by the topic sheet:
dataset catalogue, filters, sorting, aggregation, charts, saved analyses, result export.

## 2. Mandatory technology (from the general specification)

- JavaScript with ECMAScript modules. **No TypeScript.**
- Node.js LTS + **Express** for the HTTP/JSON REST API.
- **React + Vite** single-page app; React Router where needed.
- **Sequelize** with **SQLite**.
- Native web APIs (`fetch`, browser storage, **Web Workers**) where appropriate.
- Git for history and integration. Extra libraries are allowed only when justified.
- No paid services, no mandatory containers or microservices.

## 3. Mandatory functionality (baseline for every topic)

1. At least two roles with distinct permissions; real server-side authentication and authorization.
2. Related relational entities with integrity constraints.
3. At least three complete user workflows, each with acceptance criteria.
4. One multistate workflow with explicit transitions and rules.
5. Server-side validation, consistent error responses, loading/error states in the UI.
6. Filtering, sorting and pagination for at least one relevant collection.
7. One external API/service integration, or a local simulator with a clear integration contract.
8. Responsive frontend.
9. At least one critical business invariant enforced at the server/database boundary, not only in the UI.

## 4. Topic-specific rules

**Critical invariants**
- A computation returns the **same result** whether it runs in a Web Worker or on the main thread.
- Server-side filtering/pagination never **loses or duplicates** records (under stated assumptions).

**Data and workload**
- At least **100,000 seeded rows** (synthetic, reproducible seed script).
- A client-side computation expensive enough to visibly block the UI in the reference (main-thread) version.

## 5. Architectural packages (exactly two, each worth 20 points)

Each package needs: a working implementation, executable tests, measurable evidence, and a short
ADR in `docs/adr/` (problem, alternatives, decision, experiment/test, limitations).

### WRK — Browser Worker Computation (owner: Raluca)
- Expensive client-side processing without blocking the interface.
- Verify: UI responsiveness and computation time **before/after** moving the work to a Web Worker,
  identical results, progress/cancellation where relevant.
- Discuss: data transfer, thread messaging, overhead, memory.
- Design rule: the computation lives in **pure functions** (`client/src/compute/`) imported by both
  the worker and the main thread, so the "same result" invariant is directly testable.
- Optional extension: computation cancellation or typed-array transfer.

### DBP — Data-Intensive Query Optimization (owner: Tibi)
- Filtering, sorting and aggregation over 100,000 rows **in the database**; never load everything into memory.
- Verify: reproducible seed data, **query plan**, timings **before/after** optimization (e.g. indexes),
  correct pagination.
- Discuss: indexes, eager loading, N+1 queries, offset vs cursor pagination.

## 6. Quality, performance, security

- Tests: unit tests for business rules, integration tests for API + persistence, negative tests
  (validation, permissions), at least one automated **end-to-end** workflow, explicit tests for the invariants.
- Coverage report for backend code we wrote: target **≥70% statements, ≥60% branches**.
  Document excluded files (generated code, dependencies, migrations, config).
- Load test (e.g. k6 or Artillery) at **three load levels**: throughput, p50/p95 latency, error rate,
  observable resource usage, test environment described; estimate capacity against the topic's
  objective and name a likely bottleneck. Do not compare raw RPS across different machines.
- Security: never store plaintext passwords, keep secrets out of the repo, validate all input,
  check permissions on every operation and sensitive object, parameterized queries, no sensitive data
  in responses or logs, document CORS, token/cookie and error policy.

## 7. Domain design (details in `docs/requirements.md`)

- **Roles:** `admin` (manages datasets and their lifecycle) and `analyst` (explores data, saves analyses, exports).
- **Entities:** `User`, `AuthToken`, `Dataset`, `Category`, `Product`, `Sale` (≈100,000 rows), `SavedAnalysis`.
- **Multistate workflow:** dataset lifecycle `draft → importing → ready → archived` (or `failed`);
  only an admin may change the state; invalid transitions are rejected by the server.
- **External service:** exchange rates, so sales can be shown in RON or EUR (local simulator allowed for tests).

## 8. Repository structure

Current:

```
interactive-data-analysis/
├── README.md
├── AGENTS.md
├── package.json        # one package for the server and the client, with its lockfile
├── .env.example
├── .c8rc.json          # coverage settings
├── client/             # React + Vite SPA: src/ (api, auth, components, compute, pages, workers), tests/
├── server/             # Express + Sequelize + SQLite API: routes, services, models, external, security, tests
├── scripts/            # seed.js, measure-dbp.js, load-test.js
├── load/               # k6 workload of the load test (workload.js)
├── tests/e2e/          # end-to-end test (Playwright)
└── docs/               # required documentation, with adr/, packages/ and images/
```

Planned addition: `docs/ai-usage.md`.

## 9. Required deliverables

- `README.md` with setup, database init/seed, run, test, coverage, load test, production build/start.
- `.env.example` without real keys, committed lockfile.
- Docs: `docs/requirements.md`, `docs/architecture.md`, `docs/adr/`, `docs/testing.md`,
  `docs/capacity.md`, `docs/ai-usage.md`, `docs/packages/`.
- `docs/ai-usage.md`: summary of AI tools used + **one significant engineering case per student**
  (requirement, agent contribution, inspection, issue or verification, correction, outcome).

## 10. Milestones

| Milestone | Deliverables |
|---|---|
| **M1 — Analysis/design** | Requirements, roles, workflows, invariants, schema and API, architecture sketch, alternatives for WRK and DBP, workload assumptions, test plan, runnable skeleton. |
| **M2 — Backend/tests** | Working API and persistence, baseline security, core rules, unit + integration tests, initial coverage report, first verifiable package scenario. |
| **M3 — Final delivery** | Integrated SPA, E2E test, both packages verified, coverage and gap analysis, load/capacity report, ADRs, docs, demo. |

## 11. Work split

| Area | Tibi | Raluca |
|---|---|---|
| Main responsibility | Backend (`server/`) + **DBP** | Frontend (`client/`) + **WRK** |
| M1 | Schema, API endpoint list, DBP alternatives | Screen sketches, WRK alternatives |
| M1 (together) | Requirements, invariants, test plan, runnable skeleton | same |
| M2 | Models, 100k seed, auth and roles, filter/sort/pagination/aggregation endpoints, dataset lifecycle and import, saved-analyses API, exchange-rate integration, tests, coverage, first DBP experiment, DBP ADR | Login and catalogue pages on the API, loading/error states, main-thread (reference) computation |
| M3 | Express serves the built page (production mode), load test, `docs/capacity.md`, the Manage datasets page (UW-4), the My analyses page (UW-2: list, Open, Rename, Delete) | `npm run build`, charts, the Save analysis button, export, amounts in RON or EUR, Web Worker version with before/after measurements, E2E test, WRK ADR |
| M3 (together) | README, `docs/ai-usage.md`, demo | same |

Each person writes the tests for their own code and must be able to explain the whole project.

## 12. Git workflow

1. `main` always works. Nobody commits directly to `main`.
2. One branch per task, created from an up-to-date `main`: `feature/<topic>`, `fix/<topic>`, `docs/<topic>`.
3. Small, frequent commits with clear messages in the imperative mood ("Add sales model").
4. When the task is done: push, open a **pull request**, the other person reviews, then merge and delete the branch.
5. Before starting a new task: switch to `main`, pull, create the new branch.
6. Keep branches short-lived; Tibi works mostly in `server/`, Raluca mostly in `client/`.
7. Commit from your own computer with the email linked to your own GitHub account.

## 13. Rules for AI assistants

- Read this file and the relevant docs before editing.
- Stay within the task: change only the files the task needs; do not rewrite unrelated code.
- Respect the constraints above (JavaScript ESM, no TypeScript, the mandated stack).
- Never commit secrets, real API keys, `node_modules/` or database files.
- Run the tests after a change and report what passes, what fails and why.
- Explain every change so the student can inspect it and defend it; the team is accountable for all code.
