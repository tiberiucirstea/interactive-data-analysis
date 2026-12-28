import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp, pageTitle } from "./helpers.jsx";

// The chart and the heavy computation have their own tests and are not needed here.
vi.mock("../src/components/SalesChart.jsx", () => ({ default: () => null }));
vi.mock("../src/components/SimilarWeeks.jsx", () => ({ default: () => null }));

const FACETS = {
  categories: [{ id: "1", name: "Books" }, { id: "2", name: "Sport" }],
  products: [
    { id: "10", name: "Novel", categoryId: "1" },
    { id: "20", name: "Tent", categoryId: "2" },
  ],
  cities: ["Cluj-Napoca", "Iași"],
  dateRange: { from: "2024-01-01", to: "2025-12-31" },
};
const SALE = {
  id: "5", soldAt: "2025-05-04", product: "Novel", category: "Books", city: "Iași", quantity: 3, amount: 1234.5,
};

// Opens the Explore page of dataset 1. Returns a function that gives the parameters of the last sales request.
async function openExplore({ address = "/datasets/1", sales } = {}) {
  const requests = [];
  fakeServer({
    "/api/datasets/1/facets": () => Response.json({ data: FACETS }),
    "/api/datasets/1/sales": (path) => {
      requests.push(new URL(path, "http://test").searchParams);
      return sales ? sales() : listAnswer([SALE], { total: 60, offset: 0, limit: 25 });
    },
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
    "/api/datasets/": () => errorAnswer(404, "not_found", "Dataset not found"),
  });
  openApp(address);
  await logIn();
  return () => Object.fromEntries(requests.at(-1));
}

test("shows the dataset name, the total and one row for each sale", async () => {
  const lastRequest = await openExplore();
  expect(await pageTitle("Sales 2025")).toBeInTheDocument();
  expect(await screen.findByText("60 sales")).toBeInTheDocument();
  expect(screen.getByRole("row", { name: "2025-05-04 Novel Books Iași 3 1,234.50" })).toBeInTheDocument();
  expect(screen.getAllByRole("row")).toHaveLength(2);
  expect(lastRequest()).toEqual({ limit: "25", offset: "0" });
});

test("filters are sent together and choosing All removes one", async () => {
  const lastRequest = await openExplore();
  await userEvent.selectOptions(await screen.findByLabelText("City"), "Iași");
  await userEvent.selectOptions(screen.getByLabelText("Category"), "Books");
  await waitFor(() => expect(lastRequest()).toMatchObject({ city: "Iași", categoryId: "1" }));
  await userEvent.selectOptions(screen.getByLabelText("City"), "All cities");
  await waitFor(() => expect(lastRequest()).toEqual({ categoryId: "1", limit: "25", offset: "0" }));
});

test("a category shows only its products and clears the chosen product", async () => {
  const lastRequest = await openExplore();
  await userEvent.selectOptions(await screen.findByLabelText("Product"), "Tent");
  await waitFor(() => expect(lastRequest()).toMatchObject({ productId: "20" }));
  await userEvent.selectOptions(screen.getByLabelText("Category"), "Books");
  await waitFor(() => expect(lastRequest()).toEqual({ categoryId: "1", limit: "25", offset: "0" }));
  expect(screen.queryByRole("option", { name: "Tent" })).not.toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Novel" })).toBeInTheDocument();
});

test("Next and Previous change the page, and a new filter returns to page 1", async () => {
  const lastRequest = await openExplore();
  expect(await screen.findByText(/Page 1 of 3/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await userEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText(/Page 3 of 3/)).toBeInTheDocument();
  await waitFor(() => expect(lastRequest()).toMatchObject({ offset: "50" }));
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Previous" }));
  await waitFor(() => expect(lastRequest()).toMatchObject({ offset: "25" }));
  await userEvent.selectOptions(screen.getByLabelText("City"), "Iași");
  await waitFor(() => expect(lastRequest()).toMatchObject({ city: "Iași", offset: "0" }));
});

test("sorting is done by the server", async () => {
  const lastRequest = await openExplore();
  await userEvent.selectOptions(await screen.findByLabelText("Sort by"), "Amount");
  await userEvent.selectOptions(screen.getByLabelText("Order"), "Ascending");
  await waitFor(() => expect(lastRequest()).toMatchObject({ sort: "amount", order: "asc" }));
});

test("the filters in the address are kept after login", async () => {
  const lastRequest = await openExplore({ address: "/datasets/1?city=Ia%C8%99i&page=2&other=x" });
  expect(await screen.findByLabelText("City")).toHaveValue("Iași");
  await waitFor(() => expect(lastRequest()).toEqual({ city: "Iași", limit: "25", offset: "25" }));
});

test("a page after the last one shows a message with a button to the last page", async () => {
  const lastRequest = await openExplore({ address: "/datasets/1?city=Ia%C8%99i&page=50" });
  expect(await screen.findByText(/Page 50 does not exist/)).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Go to the last page" }));
  expect(await screen.findByText(/Page 3 of 3/)).toBeInTheDocument();
  await waitFor(() => expect(lastRequest()).toEqual({ city: "Iași", limit: "25", offset: "50" }));
});

test("a filter value that is not in the dataset is still shown in the list", async () => {
  await openExplore({ address: "/datasets/1?city=Atlantis" });
  expect(await screen.findByLabelText("City")).toHaveDisplayValue("Atlantis (not available)");
  await userEvent.selectOptions(screen.getByLabelText("City"), "All cities");
  await waitFor(() => expect(screen.queryByRole("option", { name: /Atlantis/ })).not.toBeInTheDocument());
});

test("shows a message when no sale matches the filters", async () => {
  await openExplore({ sales: () => listAnswer([], { total: 0, offset: 0, limit: 25 }) });
  expect(await screen.findByText("No sales match these filters.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

test("shows the server's message when a filter is not valid", async () => {
  await openExplore({ sales: () => errorAnswer(400, "validation_failed", "from must not be after to") });
  expect(await screen.findByRole("alert")).toHaveTextContent("from must not be after to");
  expect(screen.getByLabelText("City")).toBeInTheDocument();
});

test("shows an error for a dataset that does not exist", async () => {
  await openExplore({ address: "/datasets/9" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Dataset not found");
});
