import { createServer } from "node:http";
import { createApp } from "../app.js";
import { listen } from "../server.js";

// Starts the API on a free port with an in-memory database, runs the test, then stops everything.
export async function withApi(run, options = {}) {
  const app = await createApp(options);
  const server = createServer(app);
  try {
    const base = await listen(server);
    const request = (path, { json, token, headers = {}, ...rest } = {}) =>
      fetch(`${base}${path}`, {
        ...rest,
        headers: {
          ...(json === undefined ? {} : { "content-type": "application/json" }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...headers,
        },
        ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        signal: AbortSignal.timeout(5000),
      });
    await run(request, app.locals.database.models);
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    try {
      await closed;
    } finally {
      await app.locals.closeDatabase();
    }
  }
}
