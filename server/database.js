import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Sequelize } from "sequelize";
import { defineModels } from "./models/index.js";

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
