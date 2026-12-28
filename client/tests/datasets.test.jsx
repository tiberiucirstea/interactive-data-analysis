import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { errorAnswer, fakeServer, listAnswer, logIn, openApp, pageTitle } from "./helpers.jsx";

const SALES_2025 = { id: "7", name: "Sales 2025", description: "Second year", status: "ready" };

test("lists the ready datasets, each with a link to its page", async () => {
  const fetch = fakeServer({ "/api/datasets": () => listAnswer([SALES_2025]) });
  openApp("/");
  await logIn();
  expect(await screen.findByRole("link", { name: "Sales 2025" })).toHaveAttribute("href", "/datasets/7");
  expect(screen.getByText("Second year")).toBeInTheDocument();
  expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith("/api/datasets?status=ready&limit=100", expect.objectContaining({
    headers: { Authorization: "Bearer ana@example.test" },
  }));
});

test("shows a loading message, then a message when there are no datasets", async () => {
  let answer;
  fakeServer({ "/api/datasets": () => new Promise((resolve) => { answer = resolve; }) });
  openApp("/");
  await logIn();
  expect(await screen.findByText("Loading...")).toBeInTheDocument();
  answer(listAnswer([]));
  expect(await screen.findByText("There are no datasets to explore yet.")).toBeInTheDocument();
});

test("after an error, Try again loads the list", async () => {
  let working = false;
  fakeServer({
    "/api/datasets": () => (working
      ? listAnswer([SALES_2025])
      : errorAnswer(500, "internal_error", "Internal server error")),
  });
  openApp("/");
  await logIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error");
  working = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: "Sales 2025" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("an expired session returns to the login page", async () => {
  fakeServer({ "/api/datasets": () => errorAnswer(401, "authentication_required", "Log in to continue") });
  openApp("/");
  await logIn();
  expect(await pageTitle("Log in")).toBeInTheDocument();
});
