import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { runInWorker } from "../compute/runInWorker.js";
import { runOnMainThread } from "../compute/runOnMainThread.js";
import { formatAmount } from "../format.js";
import LoadError from "./LoadError.jsx";
import MovingDot from "./MovingDot.jsx";
import ScrollArea from "./ScrollArea.jsx";

const VERSIONS = {
  main: { name: "Main thread", run: runOnMainThread },
  worker: { name: "Web Worker", run: runInWorker },
};
const seconds = (milliseconds) => `${(milliseconds / 1000).toFixed(2)} s`;

// Runs the heavy computation on all sales of the dataset and shows its result and measurements.
export default function SimilarWeeks({ datasetId, money }) {
  const { authRequest } = useAuth();
  const [series, setSeries] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  const [pairs, setPairs] = useState(null);
  const [runs, setRuns] = useState([]);
  const [version, setVersion] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const controller = useRef(null);

  // Leaving the page stops the computation.
  useEffect(() => () => controller.current?.abort(), []);

  // The sales are loaded at the first run and kept, so the measured times do not include loading them.
  async function handleRun(newVersion) {
    const { signal } = controller.current = new AbortController();
    setVersion(newVersion);
    setRunning(true);
    setError(null);
    setPairs(null);
    try {
      let sales = series;
      if (!sales) {
        setStatus("Loading all sales...");
        sales = (await authRequest(`/api/datasets/${datasetId}/series`)).data;
        setSeries(sales);
        signal.throwIfAborted();
      }
      setStatus("Calculating...");
      if (newVersion === "worker") setProgress(0);
      const { pairs: newPairs, ...times } = await VERSIONS[newVersion].run(sales, { signal, onProgress: setProgress });
      setPairs(newPairs);
      setRuns((previous) => [...previous, { version: newVersion, ...times }]);
      setStatus("");
    } catch (failure) {
      setStatus(signal.aborted ? "The computation was cancelled." : "");
      if (!signal.aborted) setError(failure);
    }
    setProgress(null);
    setRunning(false);
  }

  return (
    <section>
      <h2>Weeks with similar sales</h2>
      <MovingDot />
      <p className="buttons">
        <button type="button" onClick={() => handleRun("main")} disabled={running}>Run on main thread</button>
        <button type="button" onClick={() => handleRun("worker")} disabled={running}>Run in Web Worker</button>
      </p>
      <p role="status">{status}</p>
      {progress !== null && (
        <p className="buttons">
          <label htmlFor="progress">Progress</label>
          <progress id="progress" max="100" value={progress} />
          <span>{`${progress}%`}</span>
          <button type="button" onClick={() => controller.current.abort()}>Cancel</button>
        </p>
      )}
      {error && <LoadError error={error} onRetry={() => handleRun(version)} />}
      {pairs?.length === 0 && <p>The dataset needs sales from at least two weeks.</p>}

      {pairs?.length > 0 && (
        <ScrollArea label="Similar weeks table">
          <table>
            <caption>Most similar weeks</caption>
            <thead>
              <tr><th>First week starts</th><th>Second week starts</th><th className="number">{`Difference (${money.currency})`}</th></tr>
            </thead>
            <tbody>
              {pairs.map((pair) => (
                <tr key={`${pair.firstWeek} ${pair.secondWeek}`}>
                  <td>{pair.firstWeek}</td>
                  <td>{pair.secondWeek}</td>
                  <td className="number">{formatAmount(pair.difference * money.rate)}</td>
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
              <tr>
                <th>Run</th><th>Version</th><th className="number">Computation time</th>
                <th className="number">Total time</th><th className="number">Longest pause</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>{VERSIONS[run.version].name}</td>
                  <td className="number">{seconds(run.computationMs)}</td>
                  <td className="number">{seconds(run.totalMs)}</td>
                  <td className="number">{seconds(run.longestPauseMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}
    </section>
  );
}
