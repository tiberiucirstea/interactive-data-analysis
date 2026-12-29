import { createServer } from "node:http";
import { seed } from "../../scripts/seed.js";
import { createApp } from "../../server/app.js";
import { listen } from "../../server/server.js";

// The real server for the end-to-end test: the built page and the API, with a small database in memory,
// so the development database is not used.
const app = await createApp();
if (!app.locals.servesPage) throw new Error("The page is not built: run npm run build first");
await seed(app.locals.database, { sales: 3000 });
console.log(`End-to-end test server on ${await listen(createServer(app), Number(process.argv[2]))}`);
