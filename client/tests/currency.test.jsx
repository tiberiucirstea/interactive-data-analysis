import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp } from "./helpers.jsx";

const RATE = { base: "RON", quote: "EUR", rate: 0.2, date: "2026-12-24" };
const SALE = { id: "5", soldAt: "2025-05-04", product: "Novel", category: "Books", city: "Iași", quantity: 3, amount: 1234.5 };
const goodRate = () => Response.json({ data: RATE });

// Two weeks: 100 RON each day in the first one and 200 RON each day in the second one.
const SERIES = {
  soldAt: Array.from({ length: 14 }, (_, day) => `2025-01-${String(day + 1).padStart(2, "0")}`),
  productId: Array(14).fill(1),
  city: Array(14).fill("Iași"),
  amount: Array.from({ length: 14 }, (_, day) => (day < 7 ? 100 : 200)),
};

// Opens the Explore page of dataset 1. Returns a function that counts the requests for the rate.
async function openExplore(rate, address = "/datasets/1") {
  const fetch = fakeServer({
    "/api/exchange-rates/latest": rate,
    "/api/datasets/1/facets": () => Response.json({ data: { categories: [], products: [], cities: [], dateRange: null } }),
    "/api/datasets/1/sales": () => listAnswer([SALE]),
    "/api/datasets/1/series": () => Response.json({ data: SERIES }),
    "/api/datasets/1/aggregates": (path) => {
      const { indicator, groupBy } = Object.fromEntries(new URL(path, "http://test").searchParams);
      return Response.json({ data: [{ key: "2025-01", label: "2025-01", value: 3000 }], meta: { indicator, groupBy } });
    },
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
  });
  openApp(address);
  await logIn();
  await screen.findByRole("table", { name: "Total amount by month" });
  return () => fetch.mock.calls.filter(([path]) => path === "/api/exchange-rates/latest").length;
}

const rowsOf = (table) => within(table).getAllByRole("row").map((row) => row.textContent);
const chartRows = () => rowsOf(screen.getByRole("table", { name: "Total amount by month" }));

test("EUR changes all the amounts of the page and shows the rate; RON needs no rate", async () => {
  const rateRequests = await openExplore(goodRate);
  expect(chartRows()).toEqual(["MonthTotal amount (RON)", "2025-013,000.00"]);
  expect(rateRequests()).toBe(0);
  await userEvent.click(screen.getByRole("button", { name: "Run on main thread" }));
  expect(rowsOf(await screen.findByRole("table", { name: "Most similar weeks" }))[1]).toBe("2025-01-012025-01-08700.00");

  await userEvent.selectOptions(screen.getByLabelText("Currency"), "EUR");
  expect(await screen.findByText("1 RON = 0.2 EUR (2026-12-24)")).toBeInTheDocument();
  expect(chartRows()).toEqual(["MonthTotal amount (EUR)", "2025-01600.00"]);
  expect(screen.getByRole("img", { name: "Bar chart: Total amount (EUR) by month" })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Amount (EUR)" })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: "2025-05-04 Novel Books Iași 3 246.90" })).toBeInTheDocument();
  expect(rowsOf(screen.getByRole("table", { name: "Most similar weeks" }))[1]).toBe("2025-01-012025-01-08140.00");

  await userEvent.selectOptions(screen.getByLabelText("Currency"), "RON");
  expect(chartRows()[1]).toBe("2025-013,000.00");
  expect(screen.queryByText(/1 RON =/)).not.toBeInTheDocument();
});

test("the number of sales is the same in EUR", async () => {
  await openExplore(goodRate, "/datasets/1?currency=EUR");
  await screen.findByText(/1 RON =/);
  await userEvent.selectOptions(screen.getByLabelText("Show"), "Number of sales");
  const table = await screen.findByRole("table", { name: "Number of sales by month" });
  expect(rowsOf(table)).toEqual(["MonthNumber of sales", "2025-013,000"]);
});

test("while the rate loads, the amounts stay in RON", async () => {
  let answer;
  await openExplore(() => new Promise((resolve) => { answer = resolve; }), "/datasets/1?currency=EUR");
  expect(screen.getByText("Loading the exchange rate...")).toBeInTheDocument();
  expect(chartRows()).toEqual(["MonthTotal amount (RON)", "2025-013,000.00"]);
  answer(goodRate());
  await waitFor(() => expect(chartRows()).toEqual(["MonthTotal amount (EUR)", "2025-01600.00"]));
});

test("without a rate, the amounts stay in RON with a message, and Try again asks for the rate again", async () => {
  let working = false;
  await openExplore(() => (working
    ? goodRate()
    : errorAnswer(503, "rate_unavailable", "The exchange rate is not available right now")));
  await userEvent.selectOptions(screen.getByLabelText("Currency"), "EUR");
  expect(await screen.findByRole("alert")).toHaveTextContent("The exchange rate is not available right now");
  expect(screen.getByText("The amounts are shown in RON.")).toBeInTheDocument();
  expect(chartRows()).toEqual(["MonthTotal amount (RON)", "2025-013,000.00"]);
  expect(screen.getByRole("columnheader", { name: "Amount (RON)" })).toBeInTheDocument();

  working = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(chartRows()).toEqual(["MonthTotal amount (EUR)", "2025-01600.00"]));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
