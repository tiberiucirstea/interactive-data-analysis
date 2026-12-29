import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

// Saves the settings of the page under a name, so they can be opened again from My analyses.
export default function SaveAnalysis({ datasetId, config }) {
  const { authRequest } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedName, setSavedName] = useState(null);
  const [error, setError] = useState(null);

  function showForm(visible) {
    setOpen(visible);
    setName("");
    setError(null);
  }

  // The form stays open until the server accepts the name.
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await authRequest("/api/analyses", { method: "POST", body: { name, datasetId, config } });
      showForm(false);
      setSavedName(data.name);
    } catch (failure) {
      setError(failure);
    }
    setBusy(false);
  }

  return (
    <>
      {open ? (
        <form className="fields" onSubmit={save} aria-label="Save analysis">
          <div className="field">
            <label htmlFor="analysis-name">Name</label>
            <input id="analysis-name" value={name} onChange={(event) => setName(event.target.value)}
              required maxLength={100} />
          </div>
          <button type="submit" disabled={busy}>Save</button>
          <button type="button" disabled={busy} onClick={() => showForm(false)}>Cancel</button>
        </form>
      ) : (
        <button type="button" onClick={() => { showForm(true); setSavedName(null); }}>Save analysis</button>
      )}
      {error && <p role="alert">{error.message}</p>}
      <p role="status">
        {savedName && <>{`"${savedName}" was saved. `}<Link to="/analyses">Open My analyses</Link></>}
      </p>
    </>
  );
}
