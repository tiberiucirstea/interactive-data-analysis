import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { toCsv } from "../src/exportFile.js";
import { fakeServer, listAnswer, logIn, openApp } from "./helpers.jsx";

// The heavy computation has its own tests and is not needed here.
vi.mock("../src/components/SimilarWeeks.jsx", () => ({ default: () => null }));

const GROUPS = [
  { key: "Cluj-Napoca", label: "Cluj-Napoca", value: 1500.55 },
  { key: "Iași", label: "Iași", value: 2700 },
];

// Opens the Explore page and keeps the exported files instead of saving them.
async function openExplore(address, groups = GROUPS) {
  fakeServer({
    "/api/exchange-rates/latest": () => Response.json({ data: { base: "RON", quote: "EUR", rate: 0.2, date: "2026-12-24" } }),
    "/api/datasets/1/facets": () => Response.json({ data: { categories: [], products: [], cities: [], dateRange: null } }),
    "/api/datasets/1/sales": () => listAnswer([]),
    "/api/datasets/1/aggregates": (path) => {
      const { indicator, groupBy } = Object.fromEntries(new URL(path, "http://test").searchParams);
      return Response.json({ data: groups, meta: { indicator, groupBy } });
    },
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
  });
  const files = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((content) => {
    files.push({ content });
    return "blob:test";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click() {
    files.at(-1).name = this.download;
  });
  openApp(address);
  await logIn();
  return files;
}

// The bytes are read, because reading as text would hide the mark at the beginning of the file.
const textOf = async ({ content }) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(await content.arrayBuffer());

test("CSV has the values of the table, in its order", async () => {
  const files = await openExplore("/datasets/1?groupBy=city");
  await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
  expect(files[0].name).toBe("dataset-1-sum-by-city-RON.csv");
  expect(await textOf(files[0])).toBe("\uFEFFCity,Total amount (RON)\r\nIași,2700\r\nCluj-Napoca,1500.55\r\n");
});

test("JSON in EUR has the converted values, the filters and the exchange rate", async () => {
  const files = await openExplore("/datasets/1?groupBy=city&from=2025-01-01&currency=EUR&page=2");
  await screen.findByText(/1 RON = 0.2 EUR/);
  await userEvent.click(await screen.findByRole("button", { name: "Export JSON" }));
  expect(files[0].name).toBe("dataset-1-sum-by-city-EUR.json");
  expect(JSON.parse(await textOf(files[0]))).toEqual({
    datasetId: "1", indicator: "sum", groupBy: "city", filters: { from: "2025-01-01" },
    currency: "EUR", exchangeRate: { rate: 0.2, date: "2026-12-24" },
    data: [{ key: "Iași", label: "Iași", value: 540 }, { key: "Cluj-Napoca", label: "Cluj-Napoca", value: 300.11 }],
  });
});

test("all the groups are exported, not only the 20 that are drawn, and a count has no currency", async () => {
  const products = Array.from({ length: 25 }, (_, index) => ({ key: `${index}`, label: `Product ${index}`, value: 25 - index }));
  const files = await openExplore("/datasets/1?groupBy=product&indicator=count", products);
  await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
  expect(files[0].name).toBe("dataset-1-count-by-product.csv");
  const lines = (await textOf(files[0])).trim().split("\r\n");
  expect(lines).toHaveLength(26);
  expect(lines[0]).toBe("Product,Number of sales");
});

test("CSV values with commas, quotes or formulas are written safely", () => {
  expect(toCsv([["Desk, large", 10], ['Say "hi"', 2.5], ["=SUM(A1:A2)", -5]]))
    .toBe("\uFEFF\"Desk, large\",10\r\n\"Say \"\"hi\"\"\",2.5\r\n'=SUM(A1:A2),-5\r\n");
});
