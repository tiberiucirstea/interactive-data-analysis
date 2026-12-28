import { Op } from "sequelize";

// The changes of state an admin may ask for (requirements, section 5). The results of an import,
// ready or failed, are set by the import itself.
export const TRANSITIONS = {
  start_import: { from: "draft", to: "importing" },
  retry: { from: "failed", to: "importing" },
  archive: { from: "ready", to: "archived" },
  restore: { from: "archived", to: "ready" },
};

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

export function createDataset(models, { name, description }) {
  return models.Dataset.create({ name, description, status: "draft" });
}

// The state is checked and changed by the same UPDATE, so two requests at the same time cannot both
// make the change (INV-5). Returns false when the dataset is not in the expected state.
export async function changeStatus(models, id, action) {
  const { from, to } = TRANSITIONS[action];
  const [changed] = await models.Dataset.update({ status: to }, { where: { id, status: from } });
  return changed === 1;
}
