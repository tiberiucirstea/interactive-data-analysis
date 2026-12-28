import { useState } from "react";
import { runOnMainThread } from "../compute/runOnMainThread.js";
import { createSampleSeries } from "../fixtures/sampleSeries.js";
import MovingDot from "./MovingDot.jsx";

const seconds = (milliseconds) => `${(milliseconds / 1000).toFixed(2)} s`;

// Runs the heavy computation and shows its result and measurements.
export default function SimilarWeeks() {
  const [series] = useState(() => createSampleSeries());
  const [running, setRunning] = useState(false);
  const [pairs, setPairs] = useState([]);
  const [runs, setRuns] = useState([]);

  async function handleRun() {
    setRunning(true);
    const { pairs: newPairs, ...times } = await runOnMainThread(series);
    setPairs(newPairs);
    setRuns((previous) => [...previous, times]);
    setRunning(false);
  }

  return (
    <section>
      <h2>Weeks with similar sales</h2>
      <MovingDot />
      <p>
        <button type="button" onClick={handleRun} disabled={running}>Run on main thread</button>
      </p>
      <p role="status">{running ? "Calculating..." : ""}</p>

      {pairs.length > 0 && (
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
      )}

      {runs.length > 0 && (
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
      )}
    </section>
  );
}
