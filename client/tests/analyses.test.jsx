import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp, pageTitle } from "./helpers.jsx";

// The heavy computation of the Explore page has its own tests and is not needed here.
vi.mock("../src/components/SimilarWeeks.jsx", () => ({ default: () => null }));

const analysis = (id, name, datasetId, config) => ({ id, name, datasetId, config });
const CLUJ = analysis("4", "Cluj by month", "1", {
  filters: { from: "2025-01-01", to: "2025-06-30", city: "Cluj-Napoca" },
  indicator: "count", groupBy: "month", chartType: "line", currency: "RON",
});
const BOOKS = analysis("7", "Books by city", "2", {
  filters: { productId: "12", categoryId: "3" },
  indicator: "sum", groupBy: "city", chartType: "bar", currency: "EUR",
});
const ANALYSES = [BOOKS, CLUJ];

// Opens My analyses with a fake server. "list" answers the list and "change" the requests for one
// analysis (rename and delete). Returns the changes the page sent and how many times it loaded the list.
async function openAnalyses({ list = () => listAnswer(ANALYSES), change, extraRoutes = {} } = {}) {
  const fetch = fakeServer({ "/api/analyses?": list, "/api/analyses/": (path) => change(path), ...extraRoutes });
  openApp("/analyses");
  await logIn();
  await pageTitle("My analyses");
  const changes = () => fetch.mock.calls
    .filter(([path]) => path.startsWith("/api/analyses/"))
    .map(([path, { method, body }]) => ({ path, method, ...(body && { body: JSON.parse(body) }) }));
  const listRequests = () => fetch.mock.calls.filter(([path]) => path === "/api/analyses?limit=100").length;
  return { changes, listRequests };
}

test("lists the user's analyses, each with Open, Rename and Delete; Open has the saved settings", async () => {
  await openAnalyses({ list: () => listAnswer(ANALYSES, { total: 130, offset: 0, limit: 100 }) });
  const list = await screen.findByRole("list", { name: "Saved analyses" });
  expect(within(list).getAllByRole("listitem").map((item) => item.firstChild.textContent))
    .toEqual(["Books by city", "Cluj by month"]);

  expect(screen.getByRole("link", { name: "Open: Cluj by month" })).toHaveAttribute("href",
    "/datasets/1?from=2025-01-01&to=2025-06-30&city=Cluj-Napoca&indicator=count&groupBy=month&chartType=line&currency=RON");
  expect(screen.getByRole("link", { name: "Open: Books by city" })).toHaveAttribute("href",
    "/datasets/2?categoryId=3&productId=12&indicator=sum&groupBy=city&chartType=bar&currency=EUR");
  expect(screen.getByRole("button", { name: "Rename: Books by city" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete: Books by city" })).toBeInTheDocument();
  expect(screen.getByText("Showing the first 2 of 130 analyses.")).toBeInTheDocument();
});

test("Open shows the Explore page with the saved filters, indicator, grouping and chart type", async () => {
  const aggregates = [];
  await openAnalyses({
    extraRoutes: {
      "/api/datasets/1/facets": () => Response.json({
        data: { categories: [], products: [], cities: ["Cluj-Napoca", "Iași"], dateRange: { from: "2025-01-01", to: "2025-12-31" } },
      }),
      "/api/datasets/1/sales": () => listAnswer([], { total: 0, offset: 0, limit: 25 }),
      "/api/datasets/1/aggregates": (path) => {
        const params = Object.fromEntries(new URL(path, "http://test").searchParams);
        aggregates.push(params);
        return Response.json({ data: [], meta: { indicator: params.indicator, groupBy: params.groupBy } });
      },
      "/api/datasets/1": () => Response.json({ data: { id: "1", name: "Sales 2025" } }),
    },
  });
  await userEvent.click(await screen.findByRole("link", { name: "Open: Cluj by month" }));

  await waitFor(() => expect(aggregates.at(-1)).toEqual({
    from: "2025-01-01", to: "2025-06-30", city: "Cluj-Napoca", indicator: "count", groupBy: "month",
  }));
  expect(screen.getByLabelText("Show")).toHaveValue("count");
  expect(screen.getByLabelText("Group by")).toHaveValue("month");
  expect(screen.getByLabelText("Draw as")).toHaveValue("line");
});

test("renames an analysis and loads the list again", async () => {
  let renamed = false;
  const { changes, listRequests } = await openAnalyses({
    list: () => listAnswer(renamed ? [BOOKS, { ...CLUJ, name: "Cluj, first half" }] : ANALYSES),
    change: () => {
      renamed = true;
      return Response.json({ data: { ...CLUJ, name: "Cluj, first half" } });
    },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Rename: Cluj by month" }));
  const name = screen.getByLabelText("New name");
  expect(name).toHaveValue("Cluj by month");
  await userEvent.clear(name);
  await userEvent.type(name, "  Cluj, first half ");
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));

  expect(await screen.findByText('"Cluj by month" was renamed to "Cluj, first half".'))
    .toHaveAttribute("role", "status");
  expect(changes()).toEqual([{ path: "/api/analyses/4", method: "PATCH", body: { name: "  Cluj, first half " } }]);
  expect(await screen.findByRole("link", { name: "Open: Cluj, first half" })).toBeInTheDocument();
  expect(screen.queryByLabelText("New name")).not.toBeInTheDocument();
  expect(listRequests()).toBe(2);
});

test("a name the user already has is refused and the form stays open; Cancel sends nothing", async () => {
  const { changes } = await openAnalyses({
    change: () => errorAnswer(409, "duplicate_name", "You already have an analysis with this name"),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Rename: Cluj by month" }));
  await userEvent.clear(screen.getByLabelText("New name"));
  await userEvent.type(screen.getByLabelText("New name"), "Books by city");
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You already have an analysis with this name");
  expect(screen.getByLabelText("New name")).toHaveValue("Books by city");

  await userEvent.click(screen.getByRole("button", { name: "Rename: Books by city" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Rename: Cluj by month" }));
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
  expect(screen.queryByLabelText("New name")).not.toBeInTheDocument();
  expect(changes()).toHaveLength(1);
});

test("deletes an analysis only after it is confirmed; the buttons wait for the answer", async () => {
  let deleted = false;
  let answer;
  const { changes } = await openAnalyses({
    list: () => listAnswer(deleted ? [CLUJ] : ANALYSES),
    change: () => new Promise((resolve) => { answer = resolve; }),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Delete: Books by city" }));
  expect(screen.getByText('Delete "Books by city"? This cannot be undone.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByText(/This cannot be undone/)).not.toBeInTheDocument();
  expect(changes()).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: "Delete: Books by city" }));
  await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  for (const button of screen.getAllByRole("button", { name: /:|Yes, delete|Cancel/ })) expect(button).toBeDisabled();
  deleted = true;
  answer(new Response(null, { status: 204 }));

  expect(await screen.findByText('"Books by city" was deleted.')).toHaveAttribute("role", "status");
  await waitFor(() => expect(screen.queryByRole("link", { name: "Open: Books by city" })).not.toBeInTheDocument());
  expect(changes()).toEqual([{ path: "/api/analyses/7", method: "DELETE" }]);
  expect(screen.getByRole("button", { name: "Delete: Cluj by month" })).toBeEnabled();
});

test("an analysis that no longer exists gives a message, and the list is loaded again", async () => {
  const { listRequests } = await openAnalyses({ change: () => errorAnswer(404, "not_found", "Analysis not found") });
  await userEvent.click(await screen.findByRole("button", { name: "Delete: Books by city" }));
  await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Analysis not found");
  expect(screen.queryByText(/This cannot be undone/)).not.toBeInTheDocument();
  await waitFor(() => expect(listRequests()).toBe(2));
});

test("shows a message when there are no analyses, and Try again after an error", async () => {
  let working = false;
  await openAnalyses({
    list: () => (working ? listAnswer([]) : errorAnswer(500, "internal_error", "Internal server error")),
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error");
  working = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("You have no saved analyses yet. Save one from the Explore page of a dataset."))
    .toBeInTheDocument();
});
