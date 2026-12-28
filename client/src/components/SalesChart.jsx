import { FILTERS, pickParameters } from "../api/parameters.js";
import { useServerData } from "../api/useServerData.js";
import { formatAmount, formatCount } from "../format.js";
import LoadError from "./LoadError.jsx";
import ScrollArea from "./ScrollArea.jsx";

const INDICATORS = {
  sum: { name: "Total amount", unit: " (RON)", format: formatAmount },
  avg: { name: "Average sale amount", unit: " (RON)", format: formatAmount },
  count: { name: "Number of sales", unit: "", format: formatCount },
};
const GROUPINGS = { month: "Month", category: "Category", city: "City", product: "Product" };

// Months stay in date order. The other groups are shown from the largest value to the smallest.
const inDisplayOrder = (groups, groupBy) =>
  groupBy === "month" ? groups : groups.toSorted((a, b) => b.value - a.value);

// One indicator of the filtered sales, calculated by the server for each month, category, city or product.
export default function SalesChart({ datasetId, params, onChange }) {
  const indicator = params.get("indicator") ?? "sum";
  const groupBy = params.get("groupBy") ?? "month";

  const query = pickParameters(params, FILTERS);
  query.set("indicator", indicator);
  query.set("groupBy", groupBy);
  const { loading, answer, error, retry } = useServerData(`/api/datasets/${datasetId}/aggregates?${query}`);

  return (
    <section aria-labelledby="chart-title" aria-busy={loading}>
      <h2 id="chart-title">Chart</h2>
      <p>
        <label htmlFor="indicator">Show</label>{" "}
        <select id="indicator" value={indicator} onChange={(event) => onChange({ indicator: event.target.value })}>
          {Object.entries(INDICATORS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
        </select>{" "}
        <label htmlFor="groupBy">Group by</label>{" "}
        <select id="groupBy" value={groupBy} onChange={(event) => onChange({ groupBy: event.target.value })}>
          {Object.entries(GROUPINGS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </p>

      <p role="status">
        {loading && "Loading..."}
        {!loading && answer?.data.length === 0 && "There is nothing to show for these filters."}
      </p>
      {error && <LoadError error={error} onRetry={retry} />}
      {answer?.data.length > 0 && <GroupsTable groups={answer.data} meta={answer.meta} />}
    </section>
  );
}

// "meta" says what the server calculated, so the titles are right even while a new choice is loading.
function GroupsTable({ groups, meta }) {
  const { name, unit, format } = INDICATORS[meta.indicator];
  const grouping = GROUPINGS[meta.groupBy];
  return (
    <ScrollArea label="Chart values" maxHeight="24rem">
      <table>
        <caption>{`${name} by ${grouping.toLowerCase()}`}</caption>
        <thead>
          <tr><th>{grouping}</th><th>{name + unit}</th></tr>
        </thead>
        <tbody>
          {inDisplayOrder(groups, meta.groupBy).map((group) => (
            <tr key={group.key}>
              <td>{group.label}</td>
              <td>{format(group.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollArea>
  );
}
