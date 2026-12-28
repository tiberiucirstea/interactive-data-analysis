import { Op } from "sequelize";

// Analysts see only ready datasets (INV-3); admins see every dataset.
const visibleTo = (principal) => (principal.role === "admin" ? {} : { status: "ready" });

export function findVisibleDataset(models, id, principal) {
  return models.Dataset.findOne({ where: { ...visibleTo(principal), id } });
}

export const presentDataset = (dataset) => ({
  id: String(dataset.id),
  name: dataset.name,
  description: dataset.description,
  status: dataset.status,
  createdAt: dataset.createdAt.toISOString(),
  updatedAt: dataset.updatedAt.toISOString(),
});

// The catalogue, sorted by name. The status filter is added to the visibility rule, never replaces it.
export async function listDatasets(models, principal, { status, limit, offset }) {
  const conditions = [visibleTo(principal)];
  if (status !== undefined) conditions.push({ status });
  const { count, rows } = await models.Dataset.findAndCountAll({
    where: { [Op.and]: conditions },
    order: [["name", "ASC"], ["id", "ASC"]],
    limit,
    offset,
  });
  return { total: count, datasets: rows.map(presentDataset) };
}
