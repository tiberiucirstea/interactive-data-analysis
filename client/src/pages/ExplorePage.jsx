import { useParams, useSearchParams } from "react-router-dom";
import { useServerData } from "../api/useServerData.js";
import LoadError from "../components/LoadError.jsx";
import SalesFilters from "../components/SalesFilters.jsx";
import SalesList from "../components/SalesList.jsx";
import SimilarWeeks from "../components/SimilarWeeks.jsx";

// The key starts a new page for each dataset, so nothing from the previous one stays on the screen.
export default function ExplorePage() {
  const { datasetId } = useParams();
  return <DatasetExplorer key={datasetId} datasetId={datasetId} />;
}

// Explores one dataset. The filters, sorting and page number are kept in the address, so the
// browser's Back button works and every part of the page uses the same filters.
function DatasetExplorer({ datasetId }) {
  const [params, setParams] = useSearchParams();
  const dataset = useServerData(`/api/datasets/${datasetId}`);

  // Changes some settings; an empty value removes the setting. Without a page number, page 1 is shown.
  function changeSettings(changes) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("page");
      for (const [name, value] of Object.entries(changes)) {
        if (value === "") next.delete(name);
        else next.set(name, value);
      }
      return next;
    });
  }

  if (dataset.error) return <LoadError error={dataset.error} onRetry={dataset.retry} />;
  if (!dataset.answer) return <p role="status">Loading...</p>;

  return (
    <>
      <h1>{dataset.answer.data.name}</h1>
      <SalesFilters datasetId={datasetId} params={params} onChange={changeSettings} />
      <SalesList datasetId={datasetId} params={params} onChange={changeSettings} />
      <SimilarWeeks datasetId={datasetId} />
    </>
  );
}
