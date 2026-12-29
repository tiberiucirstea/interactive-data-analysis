import { useState } from "react";
import { useServerData } from "../api/useServerData.js";
import { useAuth } from "../auth/AuthContext.jsx";
import LoadError from "../components/LoadError.jsx";
import ScrollArea from "../components/ScrollArea.jsx";

// The one action allowed in each state (docs/requirements.md, section 5). While a dataset is
// "importing", no action is offered.
const ACTIONS = {
  draft: { action: "start_import", label: "Start import" },
  failed: { action: "retry", label: "Retry" },
  ready: { action: "archive", label: "Archive" },
  archived: { action: "restore", label: "Restore" },
};

// What the page says after a successful action. "meta" tells how an import ended.
function describeResult({ data, meta }) {
  if (meta?.importError) return `The import of "${data.name}" failed: ${meta.importError}`;
  if (meta?.importedSales !== undefined) {
    return `"${data.name}" is ready: ${meta.importedSales.toLocaleString("en-US")} sales imported.`;
  }
  return `"${data.name}" is now ${data.status}.`;
}

// Dataset management for admins: create a dataset and move each one through its lifecycle.
export default function AdminPage() {
  const { authRequest } = useAuth();
  const datasets = useServerData("/api/datasets?limit=100");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  // Sends one change to the server, shows how it ended and loads the list again. A conflict (409)
  // can mean that the list is out of date, for example another admin changed a dataset, so the list
  // is loaded again then too.
  async function send(path, body, describe) {
    setBusy(true);
    setMessage(null);
    try {
      const answer = await authRequest(path, { method: "POST", body });
      setMessage({ text: describe(answer), failed: Boolean(answer.meta?.importError) });
      datasets.retry();
      return true;
    } catch (error) {
      setMessage({ text: error.message, failed: true });
      if (error.status === 409) datasets.retry();
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Manage datasets</h1>
      <CreateDataset busy={busy} onCreate={(fields) => send("/api/datasets", fields,
        ({ data }) => `"${data.name}" was created as a draft.`)} />

      <div aria-live="polite">
        {message && <p role={message.failed ? "alert" : "status"}>{message.text}</p>}
      </div>

      {datasets.loading && <p role="status">Loading...</p>}
      {datasets.error && <LoadError error={datasets.error} onRetry={datasets.retry} />}
      {datasets.answer?.data.length === 0 && <p>There are no datasets yet.</p>}
      {datasets.answer?.data.length > 0 && (
        <div className="panel">
          <ScrollArea label="Datasets">
            <table>
              <thead>
                <tr><th>Name</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {datasets.answer.data.map((dataset) => {
                  const next = ACTIONS[dataset.status];
                  return (
                    <tr key={dataset.id}>
                      <td>{dataset.name}</td>
                      <td>{dataset.status}</td>
                      <td>
                        {next && (
                          <button type="button" disabled={busy} aria-label={`${next.label}: ${dataset.name}`}
                            onClick={() => send(`/api/datasets/${dataset.id}/transitions`, { action: next.action },
                              describeResult)}>
                            {next.label}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollArea>
        </div>
      )}
    </>
  );
}

// The form for a new dataset. It is emptied only when the server has created the dataset.
function CreateDataset({ busy, onCreate }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (await onCreate({ name, description })) {
      setName("");
      setDescription("");
    }
  }

  return (
    <form className="panel fields" onSubmit={submit} aria-label="New dataset">
      <div className="field">
        <label htmlFor="dataset-name">Name</label>
        <input id="dataset-name" value={name} onChange={(event) => setName(event.target.value)}
          required maxLength={100} />
      </div>
      <div className="field">
        <label htmlFor="dataset-description">Description</label>
        <input id="dataset-description" value={description} onChange={(event) => setDescription(event.target.value)}
          maxLength={1000} />
      </div>
      <button type="submit" disabled={busy}>Create</button>
    </form>
  );
}
