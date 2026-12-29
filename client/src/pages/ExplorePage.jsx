import { useParams, useSearchParams } from "react-router-dom";
import { useCurrency } from "../api/useCurrency.js";
import { useServerData } from "../api/useServerData.js";
import CurrencyChoice from "../components/CurrencyChoice.jsx";
import LoadError from "../components/LoadError.jsx";
import SalesChart from "../components/SalesChart.jsx";
import SalesFilters from "../components/SalesFilters.jsx";
import SalesList from "../components/SalesList.jsx";
import SimilarWeeks from "../components/SimilarWeeks.jsx";

// The key starts a new page for each dataset, so nothing from the previous one stays on the screen.
export default function ExplorePage() {
  const { datasetId } = useParams();
  return <DatasetExplorer key={datasetId} datasetId={datasetId} />;
}

// Explores one dataset. The filters, sorting, page number, currency and chart settings are kept in the
// address, so the browser's Back button works and every part of the page uses the same filters.
function DatasetExplorer({ datasetId }) {
  const [params, setParams] = useSearchParams();
  const dataset = useServerData(`/api/datasets/${datasetId}`);
  const currency = useCurrency(params.get("currency"));

  // Changes some settings; an empty value removes the setting.
  function changeSettings(changes) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [name, value] of Object.entries(changes)) {
        if (value === "") next.delete(name);
        else next.set(name, value);
      }
      return next;
    });
  }

  // New filters or sorting show the sales from page 1 again. The chart does not change the page.
  const changeSales = (changes) => changeSettings({ page: "", ...changes });

  if (dataset.error) return <LoadError error={dataset.error} onRetry={dataset.retry} />;
  if (!dataset.answer) return <p role="status">Loading...</p>;

  return (
    <>
      <div className="page-title">
        <h1>{dataset.answer.data.name}</h1>
        <CurrencyChoice currency={currency} onChange={changeSettings} />
      </div>
      <SalesFilters datasetId={datasetId} params={params} onChange={changeSales} />
      <SalesList datasetId={datasetId} params={params} money={currency.money} onChange={changeSales} />
      <SalesChart datasetId={datasetId} params={params} money={currency.money} onChange={changeSettings} />
      <SimilarWeeks datasetId={datasetId} money={currency.money} />
    </>
  );
}
