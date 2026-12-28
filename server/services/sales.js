import { Op, col, fn } from "sequelize";

// The only columns a client may sort by. Anything else is rejected before it reaches SQL.
export const SORT_COLUMNS = ["soldAt", "amount", "quantity"];
export const INDICATORS = ["sum", "avg", "count"];
export const GROUPINGS = ["month", "category", "city", "product"];

const byName = (a, b) => a.name.localeCompare(b.name, "ro");
const round2 = (value) => Math.round(value * 100) / 100;

function saleConditions(datasetId, { from, to, productId, city }) {
  const where = { datasetId };
  if (from !== undefined || to !== undefined) {
    where.soldAt = {};
    if (from !== undefined) where.soldAt[Op.gte] = from;
    if (to !== undefined) where.soldAt[Op.lte] = to;
  }
  if (productId !== undefined) where.productId = productId;
  if (city !== undefined) where.city = city;
  return where;
}

// The category is stored on the product, so filtering by category joins sales with products.
const categoryCondition = ({ categoryId }) =>
  (categoryId === undefined ? {} : { where: { categoryId } });

const presentSale = (sale) => ({
  id: String(sale.id),
  soldAt: sale.soldAt,
  product: sale.Product.name,
  category: sale.Product.Category.name,
  city: sale.city,
  quantity: sale.quantity,
  amount: Number(sale.amount),
});

// One page of sales. The id is always the last sort key, so equal values never move between pages (INV-2).
export async function listSales(models, datasetId, { filters, sort, order, limit, offset }) {
  const { Sale, Product, Category } = models;
  const where = saleConditions(datasetId, filters);
  const direction = order.toUpperCase();
  const total = await Sale.count({
    where,
    include: filters.categoryId === undefined
      ? []
      : [{ model: Product, attributes: [], ...categoryCondition(filters) }],
  });
  const rows = await Sale.findAll({
    attributes: ["id", "soldAt", "city", "quantity", "amount"],
    where,
    include: [{
      model: Product,
      attributes: ["name"],
      ...categoryCondition(filters),
      include: [{ model: Category, attributes: ["name"] }],
    }],
    order: [[sort, direction], ["id", direction]],
    limit,
    offset,
  });
  return { total, sales: rows.map(presentSale) };
}

// SQL for each grouping and indicator, chosen from fixed lists (never built from the request).
const GROUP_KEYS = {
  month: () => fn("substr", col("Sale.soldAt"), 1, 7),
  category: () => col("Product.categoryId"),
  city: () => col("Sale.city"),
  product: () => col("Sale.productId"),
};
const INDICATOR_VALUES = {
  sum: () => fn("SUM", col("Sale.amount")),
  avg: () => fn("AVG", col("Sale.amount")),
  count: () => fn("COUNT", col("Sale.id")),
};

// Names shown for categories and products; a month or a city is its own label.
async function groupLabels(models, groupBy, keys) {
  const model = { category: models.Category, product: models.Product }[groupBy];
  if (!model) return new Map();
  const rows = await model.findAll({ attributes: ["id", "name"], where: { id: keys } });
  return new Map(rows.map((row) => [row.id, row.name]));
}

// The indicator for each group, computed in SQL with GROUP BY. Months are in date order,
// the other groupings in alphabetical order.
export async function aggregateSales(models, datasetId, { filters, indicator, groupBy }) {
  const { Sale, Product } = models;
  const key = GROUP_KEYS[groupBy]();
  const joinProducts = groupBy === "category" || filters.categoryId !== undefined;
  const rows = await Sale.findAll({
    attributes: [[key, "key"], [INDICATOR_VALUES[indicator](), "value"]],
    where: saleConditions(datasetId, filters),
    include: joinProducts ? [{ model: Product, attributes: [], ...categoryCondition(filters) }] : [],
    group: [key],
    raw: true,
  });
  const labels = await groupLabels(models, groupBy, rows.map((row) => row.key));
  const groups = rows.map((row) => ({
    key: String(row.key),
    label: labels.get(row.key) ?? String(row.key),
    value: indicator === "count" ? row.value : round2(row.value),
  }));
  return groupBy === "month"
    ? groups.sort((a, b) => a.key.localeCompare(b.key))
    : groups.sort((a, b) => a.label.localeCompare(b.label, "ro") || a.key.localeCompare(b.key));
}

// Values for the filter controls: only the categories, products and cities that appear in the dataset.
export async function getFacets(models, datasetId) {
  const { Sale, Product, Category } = models;
  const groups = await Sale.findAll({
    attributes: ["city", "productId", [fn("MIN", col("soldAt")), "from"], [fn("MAX", col("soldAt")), "to"]],
    where: { datasetId },
    group: ["city", "productId"],
    raw: true,
  });
  const products = await Product.findAll({
    attributes: ["id", "name", "categoryId"],
    where: { id: [...new Set(groups.map((group) => group.productId))] },
    include: [{ model: Category, attributes: ["id", "name"] }],
  });
  const categories = new Map(products.map(({ Category: category }) => [category.id, category.name]));
  const dates = groups.flatMap((group) => [group.from, group.to]).sort();
  return {
    categories: [...categories]
      .map(([id, name]) => ({ id: String(id), name }))
      .sort(byName),
    products: products
      .map((product) => ({ id: String(product.id), name: product.name, categoryId: String(product.categoryId) }))
      .sort(byName),
    cities: [...new Set(groups.map((group) => group.city))].sort((a, b) => a.localeCompare(b, "ro")),
    dateRange: dates.length === 0 ? null : { from: dates[0], to: dates.at(-1) },
  };
}

// All sales of the dataset as four parallel arrays, ordered by date, then id (input of the WRK computation).
export async function getSeries(models, datasetId) {
  const rows = await models.Sale.findAll({
    attributes: ["soldAt", "productId", "city", "amount"],
    where: { datasetId },
    order: [["soldAt", "ASC"], ["id", "ASC"]],
    raw: true,
  });
  const series = { soldAt: [], productId: [], city: [], amount: [] };
  for (const row of rows) {
    series.soldAt.push(row.soldAt);
    series.productId.push(row.productId);
    series.city.push(row.city);
    series.amount.push(Number(row.amount));
  }
  return series;
}
