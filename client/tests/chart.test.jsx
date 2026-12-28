import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp } from "./helpers.jsx";

// The heavy computation has its own tests and is not needed here.
vi.mock("../src/components/SimilarWeeks.jsx", () => ({ default: () => null }));

const FACETS = {
  categories: [], products: [], cities: ["Cluj-Napoca", "Iași"], dateRange: { from: "2025-01-01", to: "2025-12-31" },
};
const GROUPS = {
  month: [
    { key: "2025-01", label: "2025-01", value: 1200.5 },
    { key: "2025-02", label: "2025-02", value: 3400 },
  ],
  city: [
    { key: "Cluj-Napoca", label: "Cluj-Napoca", value: 1500 },
    { key: "Iași", label: "Iași", value: 2700 },
  ],
};

// Opens the Explore page of dataset 1. Returns functions that give the parameters of the last requests.
async function openChart({ address = "/datasets/1", aggregates } = {}) {
  const requests = { aggregates: [], sales: [] };
  const keep = (name, path) => {
    const params = Object.fromEntries(new URL(path, "http://test").searchParams);
    requests[name].push(params);
    return params;
  };
  fakeServer({
    "/api/datasets/1/facets": () => Response.json({ data: FACETS }),
    "/api/datasets/1/sales": (path) => {
      keep("sales", path);
      return listAnswer([], { total: 60, offset: 0, limit: 25 });
    },
    "/api/datasets/1/aggregates": (path) => {
      const { indicator, groupBy } = keep("aggregates", path);
      return aggregates ? aggregates() : Response.json({ data: GROUPS[groupBy], meta: { indicator, groupBy } });
    },
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
  });
  openApp(address);
  await logIn();
  return { lastAggregates: () => requests.aggregates.at(-1), lastSales: () => requests.sales.at(-1) };
}

const chart = () => screen.findByRole("region", { name: "Chart" });
const rowsOf = (table) => within(table).getAllByRole("row").map((row) => row.textContent);

test("starts with the total amount by month, in date order", async () => {
  const { lastAggregates } = await openChart();
  const table = await screen.findByRole("table", { name: "Total amount by month" });
  expect(rowsOf(table)).toEqual(["MonthTotal amount (RON)", "2025-011,200.50", "2025-023,400.00"]);
  expect(lastAggregates()).toEqual({ indicator: "sum", groupBy: "month" });
});

test("another indicator and grouping are calculated by the server and shown from the largest value", async () => {
  const { lastAggregates } = await openChart();
  await userEvent.selectOptions(await screen.findByLabelText("Show"), "Number of sales");
  await userEvent.selectOptions(screen.getByLabelText("Group by"), "City");
  const table = await screen.findByRole("table", { name: "Number of sales by city" });
  expect(rowsOf(table)).toEqual(["CityNumber of sales", "Iași2,700", "Cluj-Napoca1,500"]);
  expect(lastAggregates()).toEqual({ indicator: "count", groupBy: "city" });
});

test("the chart uses the same filters as the sales table", async () => {
  const { lastAggregates, lastSales } = await openChart({ address: "/datasets/1?from=2025-01-01&sort=amount" });
  await userEvent.selectOptions(await screen.findByLabelText("City"), "Iași");
  await waitFor(() => expect(lastAggregates()).toEqual({
    from: "2025-01-01", city: "Iași", indicator: "sum", groupBy: "month",
  }));
  expect(lastSales()).toMatchObject({ from: "2025-01-01", city: "Iași", sort: "amount" });
});

test("changing the chart keeps the page of the sales table", async () => {
  const { lastSales } = await openChart({ address: "/datasets/1?page=2&indicator=avg" });
  expect(await screen.findByRole("table", { name: "Average sale amount by month" })).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Group by"), "City");
  expect(await screen.findByRole("table", { name: "Average sale amount by city" })).toBeInTheDocument();
  expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
  expect(lastSales()).toMatchObject({ offset: "25" });
});

test("shows a message when there is nothing to calculate", async () => {
  await openChart({ aggregates: () => Response.json({ data: [], meta: { indicator: "sum", groupBy: "month" } }) });
  expect(await within(await chart()).findByText("There is nothing to show for these filters.")).toBeInTheDocument();
  expect(within(await chart()).queryByRole("table")).not.toBeInTheDocument();
});

test("shows an error and loads the values after Try again", async () => {
  let fails = true;
  await openChart({
    aggregates: () => (fails
      ? errorAnswer(500, "internal_error", "Internal server error")
      : Response.json({ data: GROUPS.month, meta: { indicator: "sum", groupBy: "month" } })),
  });
  expect(await within(await chart()).findByRole("alert")).toHaveTextContent("Internal server error");
  fails = false;
  await userEvent.click(within(await chart()).getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("table", { name: "Total amount by month" })).toBeInTheDocument();
});
