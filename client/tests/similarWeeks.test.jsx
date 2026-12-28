import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link } from "react-router-dom";
import { expect, test, vi } from "vitest";
import { errorAnswer, fakeServer, logIn, openApp } from "./helpers.jsx";

// The chart has its own tests and is not needed here.
vi.mock("../src/components/SalesChart.jsx", () => ({ default: () => null }));

const FACETS = { categories: [], products: [], cities: [], dateRange: null };

// One sale of 100 RON on each of the first days of 2025.
const seriesOfDays = (count) => ({
  soldAt: Array.from({ length: count }, (_, day) => `2025-01-${String(day + 1).padStart(2, "0")}`),
  productId: Array(count).fill(1),
  city: Array(count).fill("Iași"),
  amount: Array(count).fill(100),
});

async function openExplore(series, extra) {
  const fetch = fakeServer({
    "/api/datasets/1/facets": () => Response.json({ data: FACETS }),
    "/api/datasets/1/series": series,
    "/api/datasets/1/sales": () => Response.json({ data: [], meta: { total: 0, offset: 0, limit: 25 } }),
    "/api/datasets/2/facets": () => Response.json({ data: FACETS }),
    "/api/datasets/2/sales": () => Response.json({ data: [], meta: { total: 0, offset: 0, limit: 25 } }),
    "/api/datasets/2": () => Response.json({ data: { id: "2", name: "Sales 2026" } }),
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
  });
  openApp("/datasets/1", extra);
  await logIn();
  return () => fetch.mock.calls.filter(([path]) => path.endsWith("/series")).length;
}

const runButton = () => screen.findByRole("button", { name: "Run on main thread" });

test("shows the similar weeks and the times of each run, and loads the sales only once", async () => {
  const seriesRequests = await openExplore(() => Response.json({ data: seriesOfDays(14) }));
  expect(await runButton()).toBeEnabled();
  expect(seriesRequests()).toBe(0);

  await userEvent.click(await runButton());
  const result = await screen.findByRole("table", { name: "Most similar weeks" });
  expect(within(result).getByRole("row", { name: "2025-01-01 2025-01-08 0.00" })).toBeInTheDocument();

  await userEvent.click(await runButton());
  expect(await screen.findByRole("row", { name: /^2 \d+\.\d\d s \d+\.\d\d s \d+\.\d\d s$/ })).toBeInTheDocument();
  expect(seriesRequests()).toBe(1);
});

test("explains when the dataset is too short", async () => {
  await openExplore(() => Response.json({ data: seriesOfDays(13) }));
  await userEvent.click(await runButton());
  expect(await screen.findByText("The dataset needs sales from at least two weeks.")).toBeInTheDocument();
});

test("when the sales cannot be loaded, Try again runs the computation", async () => {
  let working = false;
  await openExplore(() => (working
    ? Response.json({ data: seriesOfDays(14) })
    : errorAnswer(500, "internal_error", "Internal server error")));
  await userEvent.click(await runButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error");
  working = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("table", { name: "Most similar weeks" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("opening another dataset removes the results of the previous one", async () => {
  await openExplore(
    () => Response.json({ data: seriesOfDays(14) }),
    <Link to="/datasets/2">Other dataset</Link>,
  );
  await userEvent.click(await runButton());
  expect(await screen.findByRole("table", { name: "Most similar weeks" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Other dataset" }));
  expect(await screen.findByRole("heading", { name: "Sales 2026" })).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
