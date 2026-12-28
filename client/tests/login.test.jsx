import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import App from "../src/App.jsx";
import { AuthProvider } from "../src/auth/AuthContext.jsx";

const USERS = {
  "ana@example.test": { displayName: "Ana", role: "analyst" },
  "admin@example.test": { displayName: "Admin", role: "admin" },
};

// Answers like the real server, but only for login, logout and the current user.
function fakeServer() {
  const fetch = vi.fn(async (path, { method, headers, body }) => {
    if (path === "/api/tokens" && method === "POST") {
      const { email, password } = JSON.parse(body);
      if (!USERS[email] || password !== "secret") {
        return Response.json({ error: { code: "invalid_credentials", message: "Wrong email or password" } }, { status: 401 });
      }
      return Response.json({ data: { token: email } }, { status: 201 });
    }
    if (path === "/api/me") {
      return Response.json({ data: USERS[headers.Authorization.replace("Bearer ", "")] });
    }
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function openApp(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function logIn(email, password = "secret") {
  await userEvent.type(screen.getByLabelText("Email"), email);
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
}

const pageTitle = (name) => screen.findByRole("heading", { level: 1, name });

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
  expect(fetch).toHaveBeenLastCalledWith("/api/tokens/current", expect.objectContaining({
    method: "DELETE", headers: { Authorization: "Bearer ana@example.test" },
  }));
});
