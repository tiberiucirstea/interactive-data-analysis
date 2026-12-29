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

test("draws one bar for each group, in proportion to its value", async () => {
  await openChart();
  const drawing = await screen.findByRole("img", { name: "Bar chart: Total amount (RON) by month" });
  const widths = [...drawing.querySelectorAll("rect")].map((bar) => Number(bar.getAttribute("width")));
  expect(widths).toHaveLength(2);
  expect(widths[0] / widths[1]).toBeCloseTo(1200.5 / 3400);
});

test("months can be drawn as a line, with a gap for a month without sales", async () => {
  const months = ["2024-11", "2024-12", "2025-01", "2025-03"].map((key) => ({ key, label: key, value: 3400 }));
  await openChart({
    aggregates: () => Response.json({ data: months, meta: { indicator: "sum", groupBy: "month" } }),
  });
  await userEvent.selectOptions(await screen.findByLabelText("Draw as"), "Line");
  const drawing = await screen.findByRole("img", { name: "Line chart: Total amount (RON) by month" });
  expect(drawing.querySelector("path").getAttribute("d").replace(/[^ML]/g, "")).toBe("MLLM");
  const point = drawing.querySelector("[data-month='2025-03']");
  await userEvent.hover(point);
  expect(within(drawing).getByText("2025-03: 3,400.00")).toBeInTheDocument();
  await userEvent.unhover(point);
  expect(within(drawing).queryByText("2025-03: 3,400.00")).not.toBeInTheDocument();
  expect(within(drawing).getByText("4K")).toBeInTheDocument();
  expect(within(drawing).getByText("2025-02")).toBeInTheDocument();
});

test("one month is drawn as one point", async () => {
  await openChart({
    address: "/datasets/1?chartType=line",
    aggregates: () => Response.json({ data: [GROUPS.month[0]], meta: { indicator: "sum", groupBy: "month" } }),
  });
  const point = (await screen.findByRole("img", { name: /^Line chart/ })).querySelector("circle");
  expect(Number(point.getAttribute("cx"))).toBeGreaterThan(0);
  expect(Number(point.getAttribute("cy"))).toBeGreaterThan(0);
});

test("groups that are not months are always drawn as bars", async () => {
  await openChart({ address: "/datasets/1?chartType=line&groupBy=city" });
  expect(await screen.findByRole("img", { name: "Bar chart: Total amount (RON) by city" })).toBeInTheDocument();
  expect(screen.getByLabelText("Draw as")).toBeDisabled();
  await userEvent.selectOptions(screen.getByLabelText("Group by"), "Month");
  expect(await screen.findByRole("img", { name: "Line chart: Total amount (RON) by month" })).toBeInTheDocument();
});

test("draws only the 20 largest values and says so; the table shows all of them", async () => {
  const products = Array.from({ length: 25 }, (_, index) => (
    { key: `${index}`, label: `Product ${index}`, value: index + 1 }));
  await openChart({
    address: "/datasets/1?groupBy=product",
    aggregates: () => Response.json({ data: products, meta: { indicator: "sum", groupBy: "product" } }),
  });
  const drawing = await screen.findByRole("img", { name: /by product$/ });
  expect(drawing.querySelectorAll("rect")).toHaveLength(20);
  expect(within(drawing).getByText("Product 24")).toBeInTheDocument();
  expect(within(drawing).queryByText("Product 4")).not.toBeInTheDocument();
  expect(screen.getByText("The chart shows only the 20 largest values. The table shows all 25.")).toBeInTheDocument();
  expect(within(screen.getByRole("table", { name: "Total amount by product" })).getAllByRole("row")).toHaveLength(26);
});
