import { Link } from "react-router-dom";
import { useServerData } from "../api/useServerData.js";
import LoadError from "../components/LoadError.jsx";

// Catalogue: the datasets that are ready to be explored.
export default function DatasetsPage() {
  const { loading, answer, error, retry } = useServerData("/api/datasets?status=ready&limit=100");

  return (
    <>
      <h1>Datasets</h1>
      {loading && <p role="status">Loading...</p>}
      {error && <LoadError error={error} onRetry={retry} />}
      {answer?.data.length === 0 && <p>There are no datasets to explore yet.</p>}
      {answer?.data.length > 0 && (
        <ul className="list">
          {answer.data.map((dataset) => (
            <li key={dataset.id}>
              <Link to={`/datasets/${dataset.id}`}>{dataset.name}</Link>
              <p>{dataset.description}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
