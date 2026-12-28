import { createServer } from "node:http";

// A local stand-in for the exchange-rate provider, with the same contract, so tests are repeatable
// and never use the network. Modes: "ok" answers with `rate`, "timeout" never answers,
// "error" answers 500, "malformed" answers with a body that is not JSON.
export async function startRateSimulator({ mode = "ok", rate = 0.2, date = "2026-12-24" } = {}) {
  const state = { mode, rate, date, requests: [] };
  const server = createServer((req, res) => {
    state.requests.push(req.url);
    const [, , base = "", quote = ""] = req.url.split("/");
    if (state.mode === "timeout") return;
    if (state.mode === "error") {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: 500, message: "Simulated provider error" }));
    } else if (state.mode === "malformed") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("<html>Bad gateway</html>");
    } else {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        date: state.date, base: base.toUpperCase(), quote: quote.toUpperCase(), rate: state.rate,
      }));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/rate`,
    state,
    close() {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      return closed;
    },
  };
}
