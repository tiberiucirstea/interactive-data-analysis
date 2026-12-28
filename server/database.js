import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Sequelize } from "sequelize";
import { defineModels } from "./models/index.js";

// Counts how many rows each value of each index has (SQLite ANALYZE). The query planner uses these
// numbers to choose between an index and reading the whole table, so they are updated after sales
// are added (docs/packages/dbp.md).
export async function updateStatistics(sequelize) {
  await sequelize.query("ANALYZE");
}

export async function createDatabase({ storage = ":memory:", logging = false } = {}) {
  if (storage !== ":memory:") await mkdir(dirname(storage), { recursive: true });
  const sequelize = new Sequelize({ dialect: "sqlite", storage, logging });
  const models = defineModels(sequelize);
  try {
    await sequelize.authenticate();
    await sequelize.sync();
  } catch (error) {
    await sequelize.close();
    throw error;
  }
  return {
    sequelize,
    models,
    close: () => sequelize.close(),
  };
}
