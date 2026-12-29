import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp, pageTitle } from "./helpers.jsx";

// The heavy computation has its own tests and is not needed here.
vi.mock("../src/components/SimilarWeeks.jsx", () => ({ default: () => null }));

const saved = () => Response.json({ data: { id: "4", name: "Iași by month" } }, { status: 201 });

// Opens the Explore page and the Save analysis form. Returns a function that gives the saved analyses sent.
async function openForm({ address = "/datasets/1", save = saved } = {}) {
  const fetch = fakeServer({
    "/api/analyses?": () => listAnswer([]),
    "/api/analyses": save,
    "/api/exchange-rates/latest": () => errorAnswer(503, "rate_unavailable", "The exchange rate is not available right now"),
    "/api/datasets/1/facets": () => Response.json({ data: { categories: [], products: [], cities: ["Iași"], dateRange: null } }),
    "/api/datasets/1/sales": () => listAnswer([]),
    "/api/datasets/1/aggregates": () => Response.json({
      data: [{ key: "2025-01", label: "2025-01", value: 3000 }], meta: { indicator: "sum", groupBy: "month" },
    }),
    "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
  });
  openApp(address);
  await logIn();
  await userEvent.click(await screen.findByRole("button", { name: "Save analysis" }));
  return () => fetch.mock.calls
    .filter(([path, { method }]) => path === "/api/analyses" && method === "POST")
    .map(([, { body }]) => JSON.parse(body));
}

test("saves the filters, the chart settings and the currency, then links to My analyses", async () => {
  const sent = await openForm({
    address: "/datasets/1?city=Ia%C8%99i&from=2025-01-01&indicator=count&chartType=line&currency=EUR&page=2&sort=amount",
  });
  await userEvent.type(screen.getByLabelText("Name"), "Iași by month");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/"Iași by month" was saved/)).toBeInTheDocument();
  expect(sent()).toEqual([{
    name: "Iași by month", datasetId: "1",
    config: {
      filters: { from: "2025-01-01", city: "Iași" },
      indicator: "count", groupBy: "month", chartType: "line", currency: "EUR",
    },
  }]);
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Open My analyses" }));
  expect(await pageTitle("My analyses")).toBeInTheDocument();
});

test("without any choice, the settings shown at the start are saved", async () => {
  const sent = await openForm();
  await userEvent.type(screen.getByLabelText("Name"), "Start");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0].config).toEqual({ filters: {}, indicator: "sum", groupBy: "month", chartType: "bar", currency: "RON" });
});

test("the message disappears when the settings change, because the new ones are not saved", async () => {
  await openForm();
  await userEvent.type(screen.getByLabelText("Name"), "Start");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/was saved/)).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("City"), "Iași");
  await waitFor(() => expect(screen.queryByText(/was saved/)).not.toBeInTheDocument());
});

test("a name the user already has is refused; the form stays open and another name works", async () => {
  let used = true;
  const sent = await openForm({
    save: () => (used ? errorAnswer(409, "duplicate_name", "You already have an analysis with this name") : saved()),
  });
  await userEvent.type(screen.getByLabelText("Name"), "Iași");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You already have an analysis with this name");
  expect(screen.getByLabelText("Name")).toHaveValue("Iași");

  used = false;
  await userEvent.type(screen.getByLabelText("Name"), " by month");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/was saved/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(sent().map(({ name }) => name)).toEqual(["Iași", "Iași by month"]);
});

test("an empty name is not sent, and Cancel closes the form", async () => {
  const sent = await openForm();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByLabelText("Name")).toBeInvalid();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save analysis" })).toBeInTheDocument();
  expect(sent()).toEqual([]);
});
