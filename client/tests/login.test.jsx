import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { fakeServer, logIn, openApp, pageTitle } from "./helpers.jsx";

test("a correct login opens the datasets, without the admin link for an analyst", async () => {
  fakeServer();
  openApp("/");
  await logIn("ana@example.test");
  expect(await pageTitle("Datasets")).toBeInTheDocument();
  expect(screen.getByText("Ana")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
});

test("a wrong password shows the error and empties only the password", async () => {
  fakeServer();
  openApp("/login");
  await logIn("ana@example.test", "wrong");
  expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
  expect(screen.getByLabelText("Email")).toHaveValue("ana@example.test");
  expect(screen.getByLabelText("Password")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
});

test("a guest is sent to login, then to the page they wanted", async () => {
  fakeServer();
  openApp("/analyses");
  expect(await pageTitle("Log in")).toBeInTheDocument();
  await logIn("ana@example.test");
  expect(await pageTitle("My analyses")).toBeInTheDocument();
});

test("an admin can open the admin page from the menu", async () => {
  fakeServer();
  openApp("/");
  await logIn("admin@example.test");
  await userEvent.click(await screen.findByRole("link", { name: "Admin" }));
  expect(await pageTitle("Manage datasets")).toBeInTheDocument();
});

test("an analyst cannot open the admin page by its address", async () => {
  fakeServer();
  openApp("/admin");
  await logIn("ana@example.test");
  expect(await pageTitle("Datasets")).toBeInTheDocument();
});

test("logging out returns to login and cancels the token on the server", async () => {
  const fetch = fakeServer();
  openApp("/");
  await logIn("ana@example.test");
  await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
  expect(await pageTitle("Log in")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith("/api/tokens/current", expect.objectContaining({
    method: "DELETE", headers: { Authorization: "Bearer ana@example.test" },
  }));
});

test("after Log out, the next login opens the datasets, not the page of the previous user", async () => {
  fakeServer();
  openApp("/analyses?city=Craiova");
  await logIn("ana@example.test");
  expect(await pageTitle("My analyses")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Log out" }));
  await logIn("admin@example.test");
  expect(await pageTitle("Datasets")).toBeInTheDocument();
});
