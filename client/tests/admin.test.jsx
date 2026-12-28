import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp, pageTitle } from "./helpers.jsx";

const dataset = (id, name, status) => ({ id, name, description: "", status });
const DATASETS = [
  dataset("1", "Broken dataset", "failed"),
  dataset("2", "Demo dataset", "draft"),
  dataset("3", "Old sales", "archived"),
  dataset("4", "Online shop sales", "ready"),
  dataset("5", "Sales 2026", "importing"),
];

// Opens the admin page with a fake server. "change" answers the POST requests (create and transitions)
// and "list" the GET requests for the list. Returns the requests that changed something.
async function openAdmin({ list = () => listAnswer(DATASETS), change } = {}) {
  const fetch = fakeServer({
    "/api/datasets?": list,
    "/api/datasets": (path) => change(path),
  });
  openApp("/admin");
  await logIn("admin@example.test");
  await pageTitle("Manage datasets");
  const changes = () => fetch.mock.calls
    .filter(([path, options]) => options.method === "POST" && path !== "/api/tokens")
    .map(([path, options]) => ({ path, body: JSON.parse(options.body) }));
  const listRequests = () => fetch.mock.calls.filter(([path]) => path === "/api/datasets?limit=100").length;
  return { changes, listRequests };
}

const rowOf = (name) => screen.getByRole("cell", { name }).closest("tr");

test("lists every dataset with its status and only the action allowed in that status", async () => {
  await openAdmin();
  expect(await screen.findByRole("cell", { name: "Demo dataset" })).toBeInTheDocument();
  const actions = DATASETS.map(({ name }) => {
    const row = rowOf(name);
    return [name, within(row).getAllByRole("cell")[1].textContent,
      within(row).queryByRole("button")?.textContent ?? "none"];
  });
  expect(actions).toEqual([
    ["Broken dataset", "failed", "Retry"],
    ["Demo dataset", "draft", "Start import"],
    ["Old sales", "archived", "Restore"],
    ["Online shop sales", "ready", "Archive"],
    ["Sales 2026", "importing", "none"],
  ]);
  expect(screen.getByRole("button", { name: "Start import: Demo dataset" })).toBeInTheDocument();
});

test("creates a dataset, empties the form and loads the list again", async () => {
  let created = false;
  const { changes, listRequests } = await openAdmin({
    list: () => listAnswer(created ? [...DATASETS, dataset("6", "Sales 2027", "draft")] : DATASETS),
    change: () => {
      created = true;
      return Response.json({ data: dataset("6", "Sales 2027", "draft") }, { status: 201 });
    },
  });
  await screen.findByRole("cell", { name: "Demo dataset" });
  await userEvent.type(screen.getByLabelText("Name"), "Sales 2027");
  await userEvent.type(screen.getByLabelText("Description"), "Next year");
  await userEvent.click(screen.getByRole("button", { name: "Create" }));

  expect(await screen.findByText('"Sales 2027" was created as a draft.')).toHaveAttribute("role", "status");
  expect(changes()).toEqual([{ path: "/api/datasets", body: { name: "Sales 2027", description: "Next year" } }]);
  expect(await screen.findByRole("button", { name: "Start import: Sales 2027" })).toBeInTheDocument();
  expect(listRequests()).toBe(2);
  expect(screen.getByLabelText("Name")).toHaveValue("");
  expect(screen.getByLabelText("Description")).toHaveValue("");
});

test("a name that is already used is refused with the server's message and the form keeps it", async () => {
  await openAdmin({ change: () => errorAnswer(409, "duplicate_name", "A dataset with this name already exists") });
  await screen.findByRole("cell", { name: "Demo dataset" });
  await userEvent.type(screen.getByLabelText("Name"), "Demo dataset");
  await userEvent.click(screen.getByRole("button", { name: "Create" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("A dataset with this name already exists");
  expect(screen.getByLabelText("Name")).toHaveValue("Demo dataset");
});

test("an import that succeeds says how many sales it saved; the buttons wait for the answer", async () => {
  let imported = false;
  let answer;
  const { changes } = await openAdmin({
    list: () => listAnswer(DATASETS.map((item) => (imported && item.id === "2" ? { ...item, status: "ready" } : item))),
    change: () => new Promise((resolve) => { answer = resolve; }),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Start import: Demo dataset" }));

  // While the server imports, no second action can be sent (for example by a double click).
  for (const button of screen.getAllByRole("button", { name: /:|Create/ })) expect(button).toBeDisabled();
  imported = true;
  answer(Response.json({ data: { ...DATASETS[1], status: "ready" }, meta: { importedSales: 1000 } }));

  expect(await screen.findByText('"Demo dataset" is ready: 1,000 sales imported.')).toHaveAttribute("role", "status");
  expect(changes()).toEqual([{ path: "/api/datasets/2/transitions", body: { action: "start_import" } }]);
  expect(await screen.findByRole("button", { name: "Archive: Demo dataset" })).toBeEnabled();
});

test("an import that fails shows the reason, and the dataset can be imported again with Retry", async () => {
  let failed = false;
  await openAdmin({
    list: () => listAnswer(DATASETS.map((item) => (failed && item.id === "2" ? { ...item, status: "failed" } : item))),
    change: () => {
      failed = true;
      return Response.json({
        data: { ...DATASETS[1], status: "failed" },
        meta: { importError: "Line 3: amount must be a number greater than 0, with at most 2 decimals" },
      });
    },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Start import: Demo dataset" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    'The import of "Demo dataset" failed: Line 3: amount must be a number greater than 0, with at most 2 decimals');
  expect(await screen.findByRole("button", { name: "Retry: Demo dataset" })).toBeInTheDocument();
});

test("archive and restore say the new status", async () => {
  const { changes } = await openAdmin({
    change: (path) => {
      const id = path.split("/")[3];
      const status = id === "4" ? "archived" : "ready";
      return Response.json({ data: { ...DATASETS.find((item) => item.id === id), status } });
    },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Archive: Online shop sales" }));
  expect(await screen.findByText('"Online shop sales" is now archived.')).toHaveAttribute("role", "status");
  await userEvent.click(await screen.findByRole("button", { name: "Restore: Old sales" }));
  expect(await screen.findByText('"Old sales" is now ready.')).toHaveAttribute("role", "status");
  expect(changes().map(({ body }) => body.action)).toEqual(["archive", "restore"]);
});

test("a change that another admin made first is refused, and the list is loaded again", async () => {
  const { listRequests } = await openAdmin({
    change: () => errorAnswer(409, "invalid_transition", "This action is not allowed in the current state"),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Archive: Online shop sales" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This action is not allowed in the current state");
  await waitFor(() => expect(listRequests()).toBe(2));
});

test("shows a message when there are no datasets, and Try again after an error", async () => {
  let working = false;
  await openAdmin({
    list: () => (working ? listAnswer([]) : errorAnswer(500, "internal_error", "Internal server error")),
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error");
  working = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("There are no datasets yet.")).toBeInTheDocument();
});
