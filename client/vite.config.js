import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The client folder, even when Vite is started from the repository root.
const root = fileURLToPath(new URL("./", import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  server: {
    // Requests to /api are sent to the Express server on port 3000.
    proxy: { "/api": "http://127.0.0.1:3000" },
  },
  test: {
    // Tests run in a simulated browser page.
    environment: "jsdom",
    setupFiles: "./tests/setup.js",
  },
});
