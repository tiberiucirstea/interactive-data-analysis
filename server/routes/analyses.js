import { Router } from "express";
import { requireRole } from "../auth.js";
import { HttpError } from "../errors.js";
import {
  createAnalysis, deleteAnalysis, findOwnAnalysis, listAnalyses, presentAnalysis,
} from "../services/analyses.js";
import { findVisibleDataset } from "../services/datasets.js";
import { GROUPINGS, INDICATORS } from "../services/sales.js";
import {
  FILTER_PARAMETERS, integer, invalid, oneOf, parseFilters, pathId, readBody, readParameters,
} from "./validation.js";

export const CHART_TYPES = ["bar", "line"];
export const CURRENCIES = ["RON", "EUR"];
const CONFIG_FIELDS = ["filters", "indicator", "groupBy", "chartType", "currency"];

const notFound = () => new HttpError(404, "not_found", "Analysis not found");

function parseName(name) {
  if (typeof name !== "string" || name.trim() === "" || name.trim().length > 100) {
    throw invalid("name must be a non-empty text of at most 100 characters");
  }
  return name.trim();
}

// The settings of the chart. The filters follow the same rules as the query parameters of /aggregates
// and are kept as texts, so the page can put them straight into the address of a request.
export function parseConfig(config) {
  const fields = readBody(config, CONFIG_FIELDS, "config.");
  for (const name of CONFIG_FIELDS) {
    if (fields[name] === undefined) throw invalid(`config.${name} is required`);
  }
  const filters = readBody(fields.filters, FILTER_PARAMETERS, "config.filters.");
  for (const [name, value] of Object.entries(filters)) {
    if (typeof value !== "string") throw invalid(`config.filters.${name} must be a text`);
  }
  parseFilters(filters, "config.filters.");
  return {
    filters: Object.fromEntries(FILTER_PARAMETERS.filter((name) => name in filters).map((name) => [name, filters[name]])),
    indicator: oneOf("config.indicator", fields.indicator, INDICATORS),
    groupBy: oneOf("config.groupBy", fields.groupBy, GROUPINGS),
    chartType: oneOf("config.chartType", fields.chartType, CHART_TYPES),
    currency: oneOf("config.currency", fields.currency, CURRENCIES),
  };
}

export function parseNewAnalysis(body) {
  const { name, datasetId, config } = readBody(body, ["name", "datasetId", "config"]);
  const fields = { name: parseName(name) };
  fields.datasetId = typeof datasetId === "string" ? pathId(datasetId) : 0;
  if (!fields.datasetId) throw invalid('datasetId must be the id of a dataset, as a text such as "1"');
  fields.config = parseConfig(config);
  return fields;
}

// A change of name, of settings, or both. The dataset of an analysis cannot be changed.
export function parseChanges(body) {
  const { name, config } = readBody(body, ["name", "config"]);
  if (name === undefined && config === undefined) throw invalid("Send name, config or both");
  return {
    ...(name !== undefined && { name: parseName(name) }),
    ...(config !== undefined && { config: parseConfig(config) }),
  };
}

// Names are unique for each user (AC-2.4); the database checks it.
async function withUniqueName(save) {
  try {
    return await save();
  } catch (error) {
    if (error.name !== "SequelizeUniqueConstraintError") throw error;
    throw new HttpError(409, "duplicate_name", "You already have an analysis with this name");
  }
}

export function createAnalysesRouter({ models, authenticate }) {
  const router = Router();
  router.use("/analyses", authenticate, requireRole("analyst", "admin"));

  // Another user's analysis gets the same 404 as one that does not exist (AC-2.6).
  async function ownAnalysis(req) {
    const id = pathId(req.params.id);
    const analysis = id ? await findOwnAnalysis(models, id, req.principal) : null;
    if (!analysis) throw notFound();
    return analysis;
  }

  router.get("/analyses", async (req, res) => {
    const values = readParameters(req.query, ["limit", "offset"]);
    const query = {
      limit: integer("limit", values.limit, 1, 100, 25),
      offset: integer("offset", values.offset, 0, 1_000_000_000, 0),
    };
    const { total, analyses } = await listAnalyses(models, req.principal, query);
    res.json({ data: analyses, meta: { total, offset: query.offset, limit: query.limit } });
  });

  router.post("/analyses", async (req, res) => {
    const fields = parseNewAnalysis(req.body);
    if (!(await findVisibleDataset(models, fields.datasetId, req.principal))) {
      throw invalid("datasetId must be a dataset that you can open");
    }
    const analysis = await withUniqueName(() => createAnalysis(models, req.principal, fields));
    res.status(201).location(`/api/analyses/${analysis.id}`).json({ data: presentAnalysis(analysis) });
  });

  router.get("/analyses/:id", async (req, res) => {
    readParameters(req.query, []);
    res.json({ data: presentAnalysis(await ownAnalysis(req)) });
  });

  router.patch("/analyses/:id", async (req, res) => {
    const changes = parseChanges(req.body);
    const analysis = await ownAnalysis(req);
    await withUniqueName(() => analysis.update(changes));
    res.json({ data: presentAnalysis(analysis) });
  });

  router.delete("/analyses/:id", async (req, res) => {
    const id = pathId(req.params.id);
    if (!id || !(await deleteAnalysis(models, id, req.principal))) throw notFound();
    res.status(204).end();
  });

  return router;
}
