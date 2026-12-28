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
import {
  FILTER_PARAMETERS, integer, invalid, oneOf, parseFilters, pathId, readBody, readParameters,
} from "./validation.js";

const DATASET_PARAMETERS = ["status", "limit", "offset"];
const SALES_PARAMETERS = [...FILTER_PARAMETERS, "sort", "order", "limit", "offset"];
const AGGREGATE_PARAMETERS = [...FILTER_PARAMETERS, "indicator", "groupBy", "format"];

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
    const id = pathId(req.params.id);
    const dataset = id ? await findVisibleDataset(models, id, req.principal) : null;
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
