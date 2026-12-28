import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { updateStatistics } from "../database.js";

export const IMPORT_HEADER = "soldAt,productId,city,quantity,amount";
const BATCH_SIZE = 5000;

// A problem with the import file, explained so that the admin can fix it.
export class ImportError extends Error {}

function isDate(value) {
  const parsed = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime())
    && parsed.toISOString().slice(0, 10) === value;
}

// Checks one line of the file against the rules for a sale (INV-6).
function parseLine(line, number, productIds) {
  const fail = (problem) => {
    throw new ImportError(`Line ${number}: ${problem}`);
  };
  const values = line.split(",").map((value) => value.trim());
  if (values.length !== 5) fail(`expected 5 values separated by commas, found ${values.length}`);
  const [soldAt, productId, city, quantity, amount] = values;
  if (!isDate(soldAt)) fail("soldAt must be a date in the form YYYY-MM-DD");
  if (!/^[1-9]\d{0,9}$/.test(productId) || !productIds.has(Number(productId))) {
    fail(`product ${productId.slice(0, 20)} does not exist`);
  }
  if (city === "" || city.length > 100) fail("city must be a non-empty text of at most 100 characters");
  if (!/^[1-9]\d{0,5}$/.test(quantity)) fail("quantity must be a whole number of at least 1");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    fail("amount must be a number greater than 0, with at most 2 decimals");
  }
  return { soldAt, productId: Number(productId), city, quantity: Number(quantity), amount: Number(amount) };
}

// Reads the whole file before anything is saved. Stops at the first invalid line.
export function parseImportFile(text, productIds) {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (lines[0]?.trim() !== IMPORT_HEADER) throw new ImportError(`Line 1 must be: ${IMPORT_HEADER}`);
  if (lines.length === 1) throw new ImportError("The file has no sales");
  return lines.slice(1).map((line, index) => parseLine(line, index + 2, productIds));
}

async function readImportFile(importsDir, datasetId) {
  try {
    return await readFile(join(importsDir, `${datasetId}.csv`), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") throw new ImportError(`The import file ${datasetId}.csv was not found`);
    throw error;
  }
}

// Imports <importsDir>/<dataset id>.csv into a dataset that is importing. All sales are saved in one
// transaction together with the change to ready; after any problem no sale is saved and the dataset
// becomes failed (requirements, section 5).
export async function runImport({ sequelize, models }, datasetId, importsDir) {
  const { Dataset, Product, Sale } = models;
  let sales;
  try {
    const text = await readImportFile(importsDir, datasetId);
    const productIds = new Set((await Product.findAll({ attributes: ["id"], raw: true })).map(({ id }) => id));
    sales = parseImportFile(text, productIds);
    await sequelize.transaction(async (transaction) => {
      for (let start = 0; start < sales.length; start += BATCH_SIZE) {
        const batch = sales.slice(start, start + BATCH_SIZE).map((sale) => ({ ...sale, datasetId }));
        await Sale.bulkCreate(batch, { transaction });
      }
      await Dataset.update({ status: "ready" }, { where: { id: datasetId, status: "importing" }, transaction });
    });
  } catch (error) {
    await Dataset.update({ status: "failed" }, { where: { id: datasetId, status: "importing" } });
    // Other errors (disk, database) are not shown in detail, so no internal information leaks.
    return { importError: error instanceof ImportError ? error.message : "The sales could not be saved" };
  }
  await updateStatistics(sequelize);
  return { importedSales: sales.length };
}
