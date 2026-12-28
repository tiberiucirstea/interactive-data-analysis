export const presentAnalysis = (analysis) => ({
  id: String(analysis.id),
  name: analysis.name,
  datasetId: String(analysis.datasetId),
  config: analysis.config,
  createdAt: analysis.createdAt.toISOString(),
  updatedAt: analysis.updatedAt.toISOString(),
});

// Every query includes the owner, so nobody can read, change or delete another user's analysis (INV-4).
const ownedBy = (principal) => ({ ownerId: principal.id });

export async function listAnalyses(models, principal, { limit, offset }) {
  const { count, rows } = await models.SavedAnalysis.findAndCountAll({
    where: ownedBy(principal),
    order: [["name", "ASC"], ["id", "ASC"]],
    limit,
    offset,
  });
  return { total: count, analyses: rows.map(presentAnalysis) };
}

export function findOwnAnalysis(models, id, principal) {
  return models.SavedAnalysis.findOne({ where: { ...ownedBy(principal), id } });
}

export function createAnalysis(models, principal, { name, datasetId, config }) {
  return models.SavedAnalysis.create({ ...ownedBy(principal), name, datasetId, config });
}

// Returns false when the caller has no analysis with this id.
export async function deleteAnalysis(models, id, principal) {
  return (await models.SavedAnalysis.destroy({ where: { ...ownedBy(principal), id } })) === 1;
}
