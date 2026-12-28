import { Router } from "express";
import { requireRole } from "../auth.js";
import { toCsv } from "../csv.js";
import { HttpError } from "../errors.js";
import { DATASET_STATUSES } from "../models/index.js";
import {
  changeStatus, createDataset, findVisibleDataset, listDatasets, presentDataset, TRANSITIONS,
} from "../services/datasets.js";
import { runImport } from "../services/imports.js";
import {
  aggregateSales, getFacets, getSeries, GROUPINGS, INDICATORS, listSales, SORT_COLUMNS,
} from "../services/sales.js";

const MAX_ID = 2_147_483_647;
const DATASET_PARAMETERS = ["status", "limit", "offset"];
const FILTER_PARAMETERS = ["from", "to", "categoryId", "productId", "city"];
const SALES_PARAMETERS = [...FILTER_PARAMETERS, "sort", "order", "limit", "offset"];
const AGGREGATE_PARAMETERS = [...FILTER_PARAMETERS, "indicator", "groupBy", "format"];

const invalid = (message) => new HttpError(400, "validation_failed", message);

// Rejects unknown and repeated parameters, so a typo is never silently ignored.
function readParameters(query, allowed) {
  const values = {};
  for (const [name, value] of Object.entries(query)) {
    if (!allowed.includes(name)) throw invalid(`Unknown parameter: ${name.slice(0, 40)}`);
    if (typeof value !== "string") throw invalid(`Parameter ${name} must be given only once`);
    values[name] = value;
  }
  return values;
}

function date(name, value) {
  if (value === undefined) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== value) {
    throw invalid(`${name} must be a date in the form YYYY-MM-DD`);
  }
  return value;
}

function integer(name, value, min, max, fallback) {
  if (value === undefined) return fallback;
  const number = /^\d{1,10}$/.test(value) ? Number(value) : Number.NaN;
  if (!(number >= min && number <= max)) throw invalid(`${name} must be a whole number from ${min} to ${max}`);
  return number;
}

function oneOf(name, value, allowed, fallback) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw invalid(`${name} must be one of: ${allowed.join(", ")}`);
  return value;
}

function city(value) {
  if (value === undefined) return undefined;
  if (value.trim() === "" || value.length > 100) throw invalid("city must be a non-empty text of at most 100 characters");
  return value;
}

// A JSON object with only the allowed fields.
function readBody(body, allowed) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw invalid("Send a JSON object");
  for (const name of Object.keys(body)) {
    if (!allowed.includes(name)) throw invalid(`Unknown field: ${name.slice(0, 40)}`);
  }
  return body;
}

export function parseNewDataset(body) {
  const { name, description = "" } = readBody(body, ["name", "description"]);
  if (typeof name !== "string" || name.trim() === "" || name.trim().length > 100) {
    throw invalid("name must be a non-empty text of at most 100 characters");
  }
  if (typeof description !== "string" || description.trim().length > 1000) {
    throw invalid("description must be a text of at most 1000 characters");
  }
  return { name: name.trim(), description: description.trim() };
}

export function parseTransition(body) {
  const { action } = readBody(body, ["action"]);
  if (typeof action !== "string" || !Object.hasOwn(TRANSITIONS, action)) {
    throw invalid(`action must be one of: ${Object.keys(TRANSITIONS).join(", ")}`);
  }
  return action;
}

export function parseDatasetQuery(query) {
  const values = readParameters(query, DATASET_PARAMETERS);
  return {
    status: oneOf("status", values.status, DATASET_STATUSES, undefined),
    limit: integer("limit", values.limit, 1, 100, 25),
    offset: integer("offset", values.offset, 0, 1_000_000_000, 0),
  };
}

// The filters shared by the sales list and the aggregates.
function parseFilters(values) {
  const filters = {
    from: date("from", values.from),
    to: date("to", values.to),
    categoryId: integer("categoryId", values.categoryId, 1, MAX_ID),
    productId: integer("productId", values.productId, 1, MAX_ID),
    city: city(values.city),
  };
  if (filters.from !== undefined && filters.to !== undefined && filters.from > filters.to) {
    throw invalid("from must not be after to");
  }
  return filters;
}

export function parseSalesQuery(query) {
  const values = readParameters(query, SALES_PARAMETERS);
  return {
    filters: parseFilters(values),
    sort: oneOf("sort", values.sort, SORT_COLUMNS, "soldAt"),
    order: oneOf("order", values.order, ["asc", "desc"], "desc"),
    limit: integer("limit", values.limit, 1, 100, 25),
    offset: integer("offset", values.offset, 0, 1_000_000_000, 0),
  };
}

export function parseAggregateQuery(query) {
  const values = readParameters(query, AGGREGATE_PARAMETERS);
  return {
    filters: parseFilters(values),
    indicator: oneOf("indicator", values.indicator, INDICATORS, "sum"),
    groupBy: oneOf("groupBy", values.groupBy, GROUPINGS, "month"),
    format: oneOf("format", values.format, ["json", "csv"], "json"),
  };
}

export function createDatasetsRouter({ database, authenticate, importsDir }) {
  const { models } = database;
  const router = Router();
  router.use("/datasets", authenticate, requireRole("analyst", "admin"));

  // A dataset that does not exist and one the caller may not see get the same 404.
  async function visibleDataset(req) {
    const id = /^[1-9]\d{0,9}$/.test(req.params.id) ? Number(req.params.id) : 0;
    const dataset = id > 0 && id <= MAX_ID ? await findVisibleDataset(models, id, req.principal) : null;
    if (!dataset) throw new HttpError(404, "not_found", "Dataset not found");
    return dataset;
  }

  router.get("/datasets", async (req, res) => {
    const query = parseDatasetQuery(req.query);
    const { total, datasets } = await listDatasets(models, req.principal, query);
    res.json({ data: datasets, meta: { total, offset: query.offset, limit: query.limit } });
  });

  router.post("/datasets", requireRole("admin"), async (req, res) => {
    const fields = parseNewDataset(req.body);
    let dataset;
    try {
      dataset = await createDataset(models, fields);
    } catch (error) {
      if (error.name !== "SequelizeUniqueConstraintError") throw error;
      throw new HttpError(409, "duplicate_name", "A dataset with this name already exists");
    }
    res.status(201).location(`/api/datasets/${dataset.id}`).json({ data: presentDataset(dataset) });
  });

  // Starting or retrying an import runs it in the same request; the answer says how it ended.
  router.post("/datasets/:id/transitions", requireRole("admin"), async (req, res) => {
    const action = parseTransition(req.body);
    const dataset = await visibleDataset(req);
    if (!(await changeStatus(models, dataset.id, action))) {
      await dataset.reload();
      throw new HttpError(409, "invalid_transition", `Cannot ${action} a dataset that is ${dataset.status}`);
    }
    const meta = TRANSITIONS[action].to === "importing"
      ? await runImport(database, dataset.id, importsDir)
      : undefined;
    await dataset.reload();
    res.json({ data: presentDataset(dataset), ...(meta && { meta }) });
  });

  router.get("/datasets/:id", async (req, res) => {
    readParameters(req.query, []);
    res.json({ data: presentDataset(await visibleDataset(req)) });
  });

  router.get("/datasets/:id/sales", async (req, res) => {
    const query = parseSalesQuery(req.query);
    const dataset = await visibleDataset(req);
    const { total, sales } = await listSales(models, dataset.id, query);
    res.json({ data: sales, meta: { total, offset: query.offset, limit: query.limit } });
  });

  router.get("/datasets/:id/aggregates", async (req, res) => {
    const query = parseAggregateQuery(req.query);
    const dataset = await visibleDataset(req);
    const groups = await aggregateSales(models, dataset.id, query);
    const { indicator, groupBy } = query;
    if (query.format === "json") {
      return res.json({ data: groups, meta: { indicator, groupBy } });
    }
    res.attachment(`dataset-${dataset.id}-${indicator}-by-${groupBy}.csv`);
    // The byte order mark lets spreadsheet programs read the Romanian letters correctly.
    return res.send(`\uFEFF${toCsv([[groupBy, indicator], ...groups.map((group) => [group.label, group.value])])}`);
  });

  router.get("/datasets/:id/facets", async (req, res) => {
    readParameters(req.query, []);
    const dataset = await visibleDataset(req);
    res.json({ data: await getFacets(models, dataset.id) });
  });

  router.get("/datasets/:id/series", async (req, res) => {
    readParameters(req.query, []);
    const dataset = await visibleDataset(req);
    const series = await getSeries(models, dataset.id);
    res.json({ data: series, meta: { count: series.soldAt.length } });
  });

  return router;
}
