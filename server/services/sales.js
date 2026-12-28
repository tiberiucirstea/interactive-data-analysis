import { Op, col, fn } from "sequelize";

// The only columns a client may sort by. Anything else is rejected before it reaches SQL.
export const SORT_COLUMNS = ["soldAt", "amount", "quantity"];

const byName = (a, b) => a.name.localeCompare(b.name, "ro");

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
