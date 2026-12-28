// Analysts see only ready datasets (INV-3); admins see every dataset.
export function findVisibleDataset(models, id, principal) {
  const where = principal.role === "admin" ? { id } : { id, status: "ready" };
  return models.Dataset.findOne({ where });
}
