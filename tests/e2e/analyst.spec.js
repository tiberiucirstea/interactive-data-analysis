import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../../scripts/seed.js";

const DATASET = "Online shop sales 2024-2025";

test("an analyst filters the sales, saves an analysis, opens it again and logs out", async ({ page }) => {
  // 1. Log in.
  await page.goto("/");
  await page.getByLabel("Email").fill("ana@example.test");
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();

  // 2. Open a dataset from the catalogue.
  await page.getByRole("link", { name: DATASET }).click();
  await expect(page.getByRole("heading", { level: 1, name: DATASET })).toBeVisible();
  await expect(page.getByText("3,000 sales")).toBeVisible();

  // 3. Filter the sales by city: every row of the table has this city.
  await page.getByLabel("City").selectOption("Iași");
  const cities = page.getByRole("region", { name: "Sales table" }).locator("tbody td:nth-child(4)");
  await expect(cities).toHaveText(Array(25).fill("Iași"));

  // 4. Show a chart and save the analysis.
  await page.getByLabel("Show").selectOption("Average sale amount");
  await page.getByLabel("Draw as").selectOption("Line");
  const chart = page.getByRole("img", { name: "Line chart: Average sale amount (RON) by month" });
  const table = page.getByRole("table", { name: "Average sale amount by month" });
  await expect(chart).toBeVisible();
  const values = await table.innerText();
  await page.getByRole("button", { name: "Save analysis" }).click();
  await page.getByLabel("Name").fill("Average in Iași");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText('"Average in Iași" was saved.')).toBeVisible();

  // 5. Open the saved analysis: the same settings and the same values are shown.
  await page.getByRole("link", { name: "My analyses", exact: true }).click();
  await page.getByRole("link", { name: "Open: Average in Iași" }).click();
  await expect(chart).toBeVisible();
  await expect(page.getByLabel("City")).toHaveValue("Iași");
  expect(await table.innerText()).toBe(values);

  // 6. Log out: the pages need a login again.
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await page.goto("/analyses");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});
