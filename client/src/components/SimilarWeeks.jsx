import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { runOnMainThread } from "../compute/runOnMainThread.js";
import LoadError from "./LoadError.jsx";
import MovingDot from "./MovingDot.jsx";
import ScrollArea from "./ScrollArea.jsx";

const seconds = (milliseconds) => `${(milliseconds / 1000).toFixed(2)} s`;

// Runs the heavy computation on all sales of the dataset and shows its result and measurements.
export default function SimilarWeeks({ datasetId }) {
  const { authRequest } = useAuth();
  const [series, setSeries] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  const [pairs, setPairs] = useState(null);
  const [runs, setRuns] = useState([]);

  // The sales are loaded at the first run and kept, so the measured times do not include loading them.
  async function handleRun() {
    setError(null);
    try {
      let sales = series;
      if (!sales) {
        setStatus("Loading all sales...");
        sales = (await authRequest(`/api/datasets/${datasetId}/series`)).data;
        setSeries(sales);
      }
      setStatus("Calculating...");
      const { pairs: newPairs, ...times } = await runOnMainThread(sales);
      setPairs(newPairs);
      setRuns((previous) => [...previous, times]);
    } catch (failure) {
      setError(failure);
    }
    setStatus("");
  }

  return (
    <section>
      <h2>Weeks with similar sales</h2>
      <MovingDot />
      <p>
        <button type="button" onClick={handleRun} disabled={status !== ""}>Run on main thread</button>
      </p>
      <p role="status">{status}</p>
      {error && <LoadError error={error} onRetry={handleRun} />}
      {pairs?.length === 0 && <p>The dataset needs sales from at least two weeks.</p>}

      {pairs?.length > 0 && (
        <ScrollArea label="Similar weeks table">
          <table>
            <caption>Most similar weeks</caption>
            <thead>
              <tr><th>First week starts</th><th>Second week starts</th><th>Difference (RON)</th></tr>
            </thead>
            <tbody>
              {pairs.map((pair) => (
                <tr key={`${pair.firstWeek} ${pair.secondWeek}`}>
                  <td>{pair.firstWeek}</td>
                  <td>{pair.secondWeek}</td>
                  <td>{pair.difference.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}

      {runs.length > 0 && (
        <ScrollArea label="Measurements table">
          <table>
            <caption>Measurements</caption>
            <thead>
              <tr><th>Run</th><th>Computation time</th><th>Total time</th><th>Longest pause</th></tr>
            </thead>
            <tbody>
              {runs.map((run, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>{seconds(run.computationMs)}</td>
                  <td>{seconds(run.totalMs)}</td>
                  <td>{seconds(run.longestPauseMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}
    </section>
  );
}
