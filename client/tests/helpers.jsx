import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import App from "../src/App.jsx";
import { AuthProvider } from "../src/auth/AuthContext.jsx";

const USERS = {
  "ana@example.test": { displayName: "Ana", role: "analyst" },
  "admin@example.test": { displayName: "Admin", role: "admin" },
};

export const errorAnswer = (status, code, message) =>
  Response.json({ error: { code, message } }, { status });

export const listAnswer = (data, meta = { total: data.length, offset: 0, limit: 100 }) =>
  Response.json({ data, meta });

// Replaces the real server. "routes" maps the start of an address to a function that gives the answer.
export function fakeServer(routes = {}) {
  const fetch = vi.fn(async (path, { method, headers, body }) => {
    if (path === "/api/tokens" && method === "POST") {
      const { email, password } = JSON.parse(body);
      if (!USERS[email] || password !== "secret") {
        return errorAnswer(401, "invalid_credentials", "Wrong email or password");
      }
      return Response.json({ data: { token: email } }, { status: 201 });
    }
    if (path === "/api/tokens/current") return new Response(null, { status: 204 });
    if (path === "/api/me") {
      return Response.json({ data: USERS[headers.Authorization.replace("Bearer ", "")] });
    }
    const route = Object.keys(routes).find((start) => path.startsWith(start));
    return route ? routes[route](path) : listAnswer([]);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

// "extra" is shown next to the application, for example a link used only by one test.
export function openApp(path, extra) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      {extra}
    </MemoryRouter>,
  );
}

export async function logIn(email = "ana@example.test", password = "secret") {
  await userEvent.type(screen.getByLabelText("Email"), email);
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
}

export const pageTitle = (name) => screen.findByRole("heading", { level: 1, name });
