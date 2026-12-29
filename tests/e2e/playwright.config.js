import { defineConfig } from "@playwright/test";

const PORT = 3100;

// The server is started before the test, with its own small database (tests/e2e/server.js).
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results",
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  webServer: {
    command: `node server.js ${PORT}`,
    url: `http://127.0.0.1:${PORT}/health`,
  },
});
