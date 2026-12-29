import { FILTERS, pickParameters } from "../api/parameters.js";
import { useServerData } from "../api/useServerData.js";
import LoadError from "./LoadError.jsx";
import SalesTable from "./SalesTable.jsx";
import ScrollArea from "./ScrollArea.jsx";

const PAGE_SIZE = 25;

// One page of sales. The server filters, sorts and divides them into pages.
export default function SalesList({ datasetId, params, money, onChange }) {
  const pageParam = params.get("page") ?? "";
  const page = /^[1-9]\d{0,6}$/.test(pageParam) ? Number(pageParam) : 1;

  const query = pickParameters(params, [...FILTERS, "sort", "order"]);
  query.set("limit", PAGE_SIZE);
  query.set("offset", (page - 1) * PAGE_SIZE);
  const { loading, answer, error, retry } = useServerData(`/api/datasets/${datasetId}/sales?${query}`);

  const total = answer?.meta.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section aria-busy={loading}>
      <h2>Sales</h2>
      <div className="fields">
        <div className="field">
          <label htmlFor="sort">Sort by</label>
          <select id="sort" value={params.get("sort") ?? "soldAt"}
            onChange={(event) => onChange({ sort: event.target.value })}>
            <option value="soldAt">Date</option>
            <option value="amount">Amount</option>
            <option value="quantity">Quantity</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="order">Order</label>
          <select id="order" value={params.get("order") ?? "desc"}
            onChange={(event) => onChange({ order: event.target.value })}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>
      </div>

      <p role="status">
        {loading && "Loading..."}
        {!loading && answer && (total === 0 ? "No sales match these filters." : `${total.toLocaleString("en-US")} sales`)}
      </p>
      {error && <LoadError error={error} onRetry={retry} />}
      {!loading && page > pageCount && total > 0 && (
        <p>
          {`Page ${page.toLocaleString("en-US")} does not exist. `}
          <button type="button" onClick={() => onChange({ page: pageCount })}>Go to the last page</button>
        </p>
      )}
      {total > 0 && page <= pageCount && (
        <>
          <ScrollArea label="Sales table">
            <SalesTable sales={answer.data} money={money} />
          </ScrollArea>
          <p className="buttons">
            <button type="button" disabled={page === 1} onClick={() => onChange({ page: page - 1 })}>Previous</button>
            <span>{`Page ${page.toLocaleString("en-US")} of ${pageCount.toLocaleString("en-US")}`}</span>
            <button type="button" disabled={page === pageCount} onClick={() => onChange({ page: page + 1 })}>Next</button>
          </p>
        </>
      )}
    </section>
  );
}
