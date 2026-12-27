import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Sequelize } from "sequelize";

export async function createDatabase({ storage = ":memory:", logging = false } = {}) {
  if (storage !== ":memory:") await mkdir(dirname(storage), { recursive: true });
  const sequelize = new Sequelize({ dialect: "sqlite", storage, logging });
  try {
    await sequelize.authenticate();
    await sequelize.sync();
  } catch (error) {
    await sequelize.close();
    throw error;
  }
  return {
    sequelize,
    close: () => sequelize.close(),
  };
}
