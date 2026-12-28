import { HttpError } from "../errors.js";

export const MAX_ID = 2_147_483_647;
export const FILTER_PARAMETERS = ["from", "to", "categoryId", "productId", "city"];

export const invalid = (message) => new HttpError(400, "validation_failed", message);

// The id from a path such as /api/analyses/:id, or 0 when it is not a valid id.
export function pathId(value) {
  const id = /^[1-9]\d{0,9}$/.test(value) ? Number(value) : 0;
  return id <= MAX_ID ? id : 0;
}

// Rejects unknown and repeated parameters, so a typo is never silently ignored.
export function readParameters(query, allowed) {
  const values = {};
  for (const [name, value] of Object.entries(query)) {
    if (!allowed.includes(name)) throw invalid(`Unknown parameter: ${name.slice(0, 40)}`);
    if (typeof value !== "string") throw invalid(`Parameter ${name} must be given only once`);
    values[name] = value;
  }
  return values;
}

// A JSON object with only the allowed fields. `prefix` names an object inside the body, e.g. "config.".
export function readBody(body, allowed, prefix = "") {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw invalid(prefix ? `${prefix.slice(0, -1)} must be a JSON object` : "Send a JSON object");
  }
  for (const name of Object.keys(body)) {
    if (!allowed.includes(name)) throw invalid(`Unknown field: ${prefix}${name.slice(0, 40)}`);
  }
  return body;
}

export function date(name, value) {
  if (value === undefined) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== value) {
    throw invalid(`${name} must be a date in the form YYYY-MM-DD`);
  }
  return value;
}

export function integer(name, value, min, max, fallback) {
  if (value === undefined) return fallback;
  const number = /^\d{1,10}$/.test(value) ? Number(value) : Number.NaN;
  if (!(number >= min && number <= max)) throw invalid(`${name} must be a whole number from ${min} to ${max}`);
  return number;
}

export function oneOf(name, value, allowed, fallback) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw invalid(`${name} must be one of: ${allowed.join(", ")}`);
  return value;
}

function city(name, value) {
  if (value === undefined) return undefined;
  if (value.trim() === "" || value.length > 100) throw invalid(`${name} must be a non-empty text of at most 100 characters`);
  return value;
}

// The filters shared by the sales list, the aggregates and the saved analyses.
export function parseFilters(values, prefix = "") {
  const filters = {
    from: date(`${prefix}from`, values.from),
    to: date(`${prefix}to`, values.to),
    categoryId: integer(`${prefix}categoryId`, values.categoryId, 1, MAX_ID),
    productId: integer(`${prefix}productId`, values.productId, 1, MAX_ID),
    city: city(`${prefix}city`, values.city),
  };
  if (filters.from !== undefined && filters.to !== undefined && filters.from > filters.to) {
    throw invalid(`${prefix}from must not be after ${prefix}to`);
  }
  return filters;
}
