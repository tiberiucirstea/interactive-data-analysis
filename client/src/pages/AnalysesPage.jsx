import { useState } from "react";
import { Link } from "react-router-dom";
import { FILTERS } from "../api/parameters.js";
import { useServerData } from "../api/useServerData.js";
import { useAuth } from "../auth/AuthContext.jsx";
import LoadError from "../components/LoadError.jsx";

// The address of the Explore page with the saved settings, in the names that page reads from its
// address (docs/ui.md, section 5).
export function exploreAddress({ datasetId, config }) {
  const params = new URLSearchParams();
  for (const name of FILTERS) {
    if (config.filters[name] !== undefined) params.set(name, config.filters[name]);
  }
  params.set("indicator", config.indicator);
  params.set("groupBy", config.groupBy);
  params.set("chartType", config.chartType);
  params.set("currency", config.currency);
  return `/datasets/${datasetId}?${params}`;
}

// The user's own saved analyses, in name order. Each one can be opened, renamed or deleted.
export default function AnalysesPage() {
  const { authRequest } = useAuth();
  const analyses = useServerData("/api/analyses?limit=100");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  // The analysis that is being renamed or whose delete waits to be confirmed: { id, task }.
  const [editing, setEditing] = useState(null);

  // Sends one change, shows how it ended and loads the list again. A 404 means that the analysis no
  // longer exists, for example it was deleted in another tab, so the list is loaded again then too.
  async function send(path, options, describe) {
    setBusy(true);
    setMessage(null);
    try {
      const answer = await authRequest(path, options);
      setMessage({ text: describe(answer), failed: false });
      setEditing(null);
      analyses.retry();
    } catch (error) {
      setMessage({ text: error.message, failed: true });
      if (error.status === 404) {
        setEditing(null);
        analyses.retry();
      }
    } finally {
      setBusy(false);
    }
  }

  const rename = (analysis, name) => send(`/api/analyses/${analysis.id}`, { method: "PATCH", body: { name } },
    ({ data }) => `"${analysis.name}" was renamed to "${data.name}".`);
  const remove = (analysis) => send(`/api/analyses/${analysis.id}`, { method: "DELETE" },
    () => `"${analysis.name}" was deleted.`);

  const list = analyses.answer;
  return (
    <>
      <h1>My analyses</h1>

      <div aria-live="polite">
        {message && <p role={message.failed ? "alert" : "status"}>{message.text}</p>}
      </div>

      {analyses.loading && <p role="status">Loading...</p>}
      {analyses.error && <LoadError error={analyses.error} onRetry={analyses.retry} />}
      {list?.data.length === 0 && <p>You have no saved analyses yet. Save one from the Explore page of a dataset.</p>}
      {list?.data.length > 0 && (
        <ul className="list" aria-label="Saved analyses">
          {list.data.map((analysis) => {
            const task = editing?.id === analysis.id ? editing.task : null;
            return (
              <li key={analysis.id} className="row">
                {task === "rename" ? (
                  <RenameForm analysis={analysis} busy={busy} onRename={(name) => rename(analysis, name)}
                    onCancel={() => setEditing(null)} />
                ) : (
                  <>
                    <span>{analysis.name}</span>
                    <Link to={exploreAddress(analysis)} aria-label={`Open: ${analysis.name}`}>Open</Link>
                    <button type="button" disabled={busy} aria-label={`Rename: ${analysis.name}`}
                      onClick={() => setEditing({ id: analysis.id, task: "rename" })}>Rename</button>
                    <button type="button" disabled={busy} aria-label={`Delete: ${analysis.name}`}
                      onClick={() => setEditing({ id: analysis.id, task: "delete" })}>Delete</button>
                  </>
                )}
                {task === "delete" && (
                  <p className="buttons">
                    <span>Delete &quot;{analysis.name}&quot;? This cannot be undone.</span>
                    <button type="button" disabled={busy} onClick={() => remove(analysis)}>Yes, delete</button>
                    <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {list && list.meta.total > list.data.length && (
        <p>Showing the first {list.data.length} of {list.meta.total} analyses.</p>
      )}
    </>
  );
}

// Changes the name of one analysis in its row. The form stays open until the server accepts the name.
function RenameForm({ analysis, busy, onRename, onCancel }) {
  const [name, setName] = useState(analysis.name);
  const id = `analysis-name-${analysis.id}`;

  function submit(event) {
    event.preventDefault();
    if (name.trim() === analysis.name) onCancel();
    else onRename(name);
  }

  return (
    <form className="fields" onSubmit={submit} aria-label={`Rename ${analysis.name}`}>
      <div className="field">
        <label htmlFor={id}>New name</label>
        <input id={id} value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
      </div>
      <button type="submit" disabled={busy}>Save name</button>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </form>
  );
}
