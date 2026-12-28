import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabase, updateStatistics } from "../server/database.js";
import { hashPassword } from "../server/security/passwords.js";

export const DEMO_PASSWORD = "correct horse";

const CATEGORIES = [
  { name: "Electronics", minPrice: 50, maxPrice: 4000,
    items: ["Phone", "Laptop", "Tablet", "Headphones", "Monitor", "Keyboard", "Mouse", "Speaker", "Smartwatch", "Camera"] },
  { name: "Books", minPrice: 20, maxPrice: 200,
    items: ["Novel", "Cookbook", "Biography", "Comic", "Textbook", "Poetry", "Atlas", "Dictionary", "Thriller", "Fantasy"] },
  { name: "Clothing", minPrice: 40, maxPrice: 800,
    items: ["Jacket", "T-shirt", "Jeans", "Dress", "Sweater", "Shoes", "Scarf", "Hat", "Coat", "Shirt"] },
  { name: "Home", minPrice: 20, maxPrice: 1500,
    items: ["Desk lamp", "Chair", "Table", "Pillow", "Blanket", "Mug", "Vase", "Mirror", "Shelf", "Rug"] },
  { name: "Sport", minPrice: 30, maxPrice: 3000,
    items: ["Bicycle", "Yoga mat", "Dumbbells", "Tennis racket", "Football", "Running shoes", "Helmet", "Backpack", "Tent", "Skates"] },
];
const VARIANTS = [["Basic", 0.6], ["Plus", 0.85], ["Pro", 1.1], ["Max", 1.4]];
const CITIES = [
  ["București", 30], ["Cluj-Napoca", 14], ["Iași", 12], ["Timișoara", 12],
  ["Constanța", 10], ["Brașov", 10], ["Craiova", 6], ["Oradea", 6],
];
const USERS = [
  ["admin@example.test", "Admin", "admin"],
  ["ana@example.test", "Ana", "analyst"],
  ["mihai@example.test", "Mihai", "analyst"],
];
const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2024, 0, 1);
const DAY_COUNT = 731;
const IMPORT_FIRST_DAY = Date.UTC(2026, 0, 1);
const IMPORT_DAY_COUNT = 365;
const BATCH_SIZE = 5000;

// Seasonal demand per category, by month (0 = January).
function categoryFactor(categoryName, month) {
  if (categoryName === "Electronics" && month >= 10) return 1.5;
  if (categoryName === "Sport" && month >= 5 && month <= 7) return 1.6;
  if (categoryName === "Books" && month === 8) return 1.5;
  if (categoryName === "Clothing" && [2, 8, 9].includes(month)) return 1.3;
  return 1;
}

function dayFactor(date) {
  const weekday = date.getUTCDay();
  const month = date.getUTCMonth();
  let factor = weekday === 0 || weekday === 6 ? 1.3 : 1;
  if (month === 10) factor *= 1.3;
  if (month === 11) factor *= 1.6;
  return factor;
}

// Deterministic pseudo-random numbers (mulberry32): the same seed gives the same data.
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedPicker(weights, random) {
  const cumulative = [];
  let total = 0;
  for (const weight of weights) cumulative.push((total += weight));
  return () => {
    const target = random() * total;
    let low = 0;
    let high = cumulative.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cumulative[middle] > target) high = middle;
      else low = middle + 1;
    }
    return low;
  };
}

const round2 = (value) => Math.round(value * 100) / 100;
const daysFrom = (first, count) => Array.from({ length: count }, (_, index) => new Date(first + index * DAY_MS));

// Returns a function that makes one random sale on one of the given days.
function salePicker(days, productsByCategory, random) {
  const pickDay = weightedPicker(days.map(dayFactor), random);
  const pickCity = weightedPicker(CITIES.map(([, weight]) => weight), random);
  const categoryPickers = Array.from({ length: 12 }, (_, month) =>
    weightedPicker(CATEGORIES.map(({ name }) => categoryFactor(name, month)), random));
  const pickQuantity = weightedPicker([60, 25, 10, 3, 2], random);
  return () => {
    const day = days[pickDay()];
    const categoryProducts = productsByCategory[categoryPickers[day.getUTCMonth()]()];
    const product = categoryProducts[Math.floor(random() * categoryProducts.length)];
    const quantity = pickQuantity() + 1;
    return {
      productId: product.id,
      city: CITIES[pickCity()][0],
      soldAt: day.toISOString().slice(0, 10),
      quantity,
      amount: round2(Number(product.unitPrice) * quantity),
    };
  };
}

// The sample file that the import of the draft dataset reads (requirements, section 5).
async function writeImportFile(importsDir, datasetId, nextSale, count) {
  const lines = ["soldAt,productId,city,quantity,amount"];
  for (let index = 0; index < count; index += 1) {
    const { soldAt, productId, city, quantity, amount } = nextSale();
    lines.push([soldAt, productId, city, quantity, amount].join(","));
  }
  await mkdir(importsDir, { recursive: true });
  const file = join(importsDir, `${datasetId}.csv`);
  await writeFile(file, `${lines.join("\n")}\n`);
  return file;
}

// importsDir: where to write the sample import file; without it, no file is written (tests).
export async function seed(database, {
  sales = 100_000, randomSeed = 2026, password = DEMO_PASSWORD, importsDir, importSales = 1000,
} = {}) {
  const { sequelize, models } = database;
  const { User, Dataset, Category, Product, Sale } = models;
  const random = createRandom(randomSeed);

  await sequelize.sync({ force: true });

  const users = [];
  for (const [email, displayName, role] of USERS) {
    users.push({ email, displayName, role, ...await hashPassword(password) });
  }
  await User.bulkCreate(users);

  const categories = await Category.bulkCreate(CATEGORIES.map(({ name }) => ({ name })));
  const productRows = [];
  CATEGORIES.forEach((category, index) => {
    for (const item of category.items) {
      const basePrice = category.minPrice + random() * (category.maxPrice - category.minPrice) * 0.7;
      for (const [variant, multiplier] of VARIANTS) {
        productRows.push({
          name: `${item} ${variant}`,
          categoryId: categories[index].id,
          unitPrice: round2(Math.max(category.minPrice, basePrice * multiplier)),
        });
      }
    }
  });
  const products = await Product.bulkCreate(productRows);
  const productsByCategory = categories.map((category) =>
    products.filter((product) => product.categoryId === category.id));

  const [readyDataset, draftDataset] = await Dataset.bulkCreate([
    { name: "Online shop sales 2024-2025", status: "ready",
      description: "Synthetic sales of an online shop in Romania, January 2024 to December 2025." },
    { name: "Online shop sales 2026", status: "draft",
      description: "Empty dataset used to demonstrate the dataset lifecycle." },
  ]);

  const nextSale = salePicker(daysFrom(FIRST_DAY, DAY_COUNT), productsByCategory, random);
  await sequelize.transaction(async (transaction) => {
    for (let start = 0; start < sales; start += BATCH_SIZE) {
      const batch = [];
      for (let index = start; index < Math.min(start + BATCH_SIZE, sales); index += 1) {
        batch.push({ datasetId: readyDataset.id, ...nextSale() });
      }
      await Sale.bulkCreate(batch, { transaction });
    }
  });
  await updateStatistics(sequelize);

  if (importsDir !== undefined) {
    // A separate random sequence, so the file does not change the sales above.
    const nextImportSale = salePicker(
      daysFrom(IMPORT_FIRST_DAY, IMPORT_DAY_COUNT), productsByCategory, createRandom(randomSeed + 1),
    );
    await writeImportFile(importsDir, draftDataset.id, nextImportSale, importSales);
  }

  return {
    users: users.length,
    categories: categories.length,
    products: products.length,
    datasets: 2,
    sales,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const storage = process.env.SQLITE_STORAGE
    ?? fileURLToPath(new URL("../data/app.sqlite", import.meta.url));
  const sales = Number(process.env.SEED_SALES ?? 100_000);
  const importsDir = fileURLToPath(new URL("../data/imports/", import.meta.url));
  const started = performance.now();
  const database = await createDatabase({ storage });
  try {
    const summary = await seed(database, { sales, importsDir });
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`Seeded ${storage} in ${seconds} s:`, summary);
    console.log(`Sample import file for the draft dataset written in ${importsDir}`);
    console.log(`Demo users (local only): ${USERS.map(([email]) => email).join(", ")}; password "${DEMO_PASSWORD}"`);
  } finally {
    await database.close();
  }
}
