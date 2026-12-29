import { FILTERS, pickParameters } from "../api/parameters.js";
import { useServerData } from "../api/useServerData.js";
import { downloadFile, toCsv } from "../exportFile.js";
import { formatAmount, formatCount } from "../format.js";
import BarChart from "./BarChart.jsx";
import LineChart from "./LineChart.jsx";
import LoadError from "./LoadError.jsx";
import SaveAnalysis from "./SaveAnalysis.jsx";
import ScrollArea from "./ScrollArea.jsx";

const INDICATORS = {
  sum: { name: "Total amount", isAmount: true, format: formatAmount },
  avg: { name: "Average sale amount", isAmount: true, format: formatAmount },
  count: { name: "Number of sales", isAmount: false, format: formatCount },
};
const GROUPINGS = { month: "Month", category: "Category", city: "City", product: "Product" };
const MAX_BARS = 20;

// Months stay in date order. The other groups are shown from the largest value to the smallest.
const inDisplayOrder = (groups, groupBy) =>
  groupBy === "month" ? groups : groups.toSorted((a, b) => b.value - a.value);

const toCents = (value) => Math.round(value * 100) / 100;

// One indicator of the filtered sales, calculated by the server for each month, category, city or product.
export default function SalesChart({ datasetId, params, money, onChange }) {
  const indicator = params.get("indicator") ?? "sum";
  const groupBy = params.get("groupBy") ?? "month";
  const chartType = params.get("chartType") === "line" ? "line" : "bar";

  // What Save analysis keeps.
  const config = {
    filters: Object.fromEntries(pickParameters(params, FILTERS)),
    indicator, groupBy, chartType,
    currency: params.get("currency") === "EUR" ? "EUR" : "RON",
  };

  const query = pickParameters(params, FILTERS);
  query.set("indicator", indicator);
  query.set("groupBy", groupBy);
  const { loading, answer, error, retry } = useServerData(`/api/datasets/${datasetId}/aggregates?${query}`);

  return (
    <section aria-labelledby="chart-title" aria-busy={loading}>
      <h2 id="chart-title">Chart</h2>
      <div className="fields">
        <div className="field">
          <label htmlFor="indicator">Show</label>
          <select id="indicator" value={indicator} onChange={(event) => onChange({ indicator: event.target.value })}>
            {Object.entries(INDICATORS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="groupBy">Group by</label>
          <select id="groupBy" value={groupBy} onChange={(event) => onChange({ groupBy: event.target.value })}>
            {Object.entries(GROUPINGS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        {/* A line shows a change in time, so only months can be drawn as a line. */}
        <div className="field">
          <label htmlFor="chartType">Draw as</label>
          <select id="chartType" value={groupBy === "month" ? chartType : "bar"} disabled={groupBy !== "month"}
            onChange={(event) => onChange({ chartType: event.target.value })}>
            <option value="bar">Bars</option>
            <option value="line">Line</option>
          </select>
        </div>
      </div>

      <p role="status">
        {loading && "Loading..."}
        {!loading && answer?.data.length === 0 && "There is nothing to show for these filters."}
      </p>
      {error && <LoadError error={error} onRetry={retry} />}
      {answer?.data.length > 0 && (
        <Result datasetId={datasetId} config={config} groups={answer.data} meta={answer.meta} money={money}
          loading={loading} />
      )}
    </section>
  );
}

// The chart, the buttons for saving and exporting, and the table with the same values.
// "meta" says what the server calculated, so the titles are right even while a new choice is loading.
function Result({ datasetId, config, groups, meta, money, loading }) {
  const { name, isAmount, format } = INDICATORS[meta.indicator];
  const byMonth = meta.groupBy === "month";
  const unit = isAmount ? ` (${money.currency})` : "";
  const ordered = inDisplayOrder(groups, meta.groupBy)
    .map((group) => (isAmount ? { ...group, value: group.value * money.rate } : group));
  const drawn = byMonth ? ordered : ordered.slice(0, MAX_BARS);
  const Drawing = byMonth && config.chartType === "line" ? LineChart : BarChart;
  const by = `by ${GROUPINGS[meta.groupBy].toLowerCase()}`;

  // The files have the values of the table, in the currency that is shown.
  const fileName = `dataset-${datasetId}-${meta.indicator}-by-${meta.groupBy}${isAmount ? `-${money.currency}` : ""}`;
  function exportCsv() {
    const rows = ordered.map((group) => [group.label, toCents(group.value)]);
    downloadFile(`${fileName}.csv`, "text/csv", toCsv([[GROUPINGS[meta.groupBy], name + unit], ...rows]));
  }
  function exportJson() {
    const content = { datasetId, ...meta, filters: config.filters };
    if (isAmount) content.currency = money.currency;
    if (isAmount && money.date) content.exchangeRate = { rate: money.rate, date: money.date };
    content.data = ordered.map((group) => ({ ...group, value: toCents(group.value) }));
    downloadFile(`${fileName}.json`, "application/json", JSON.stringify(content, null, 2));
  }

  return (
    <>
      <ScrollArea label="Chart drawing">
        <Drawing groups={drawn} title={`${name}${unit} ${by}`} format={format} />
      </ScrollArea>
      {drawn.length < ordered.length && (
        <p>{`The chart shows only the ${MAX_BARS} largest values. The table shows all ${formatCount(ordered.length)}.`}</p>
      )}
      <div className="buttons">
        <SaveAnalysis datasetId={datasetId} config={config} />
        <button type="button" disabled={loading} onClick={exportCsv}>Export CSV</button>
        <button type="button" disabled={loading} onClick={exportJson}>Export JSON</button>
      </div>
      {/* The key starts a new table for each choice, so it is shown from its first row. */}
      <ScrollArea key={`${name} ${by}`} label="Chart values" maxHeight="24rem">
        <table>
          <caption>{`${name} ${by}`}</caption>
          <thead>
            <tr><th>{GROUPINGS[meta.groupBy]}</th><th className="number">{name + unit}</th></tr>
          </thead>
          <tbody>
            {ordered.map((group) => (
              <tr key={group.key}>
                <td>{group.label}</td>
                <td className="number">{format(group.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
    </>
  );
}
