import { useServerData } from "../api/useServerData.js";
import LoadError from "./LoadError.jsx";

// A value from the address that is not in the list is still shown, so the user sees what filters the sales.
function SelectFilter({ id, label, allLabel, options, value, onChange }) {
  const known = value === "" || options.some((option) => option.id === value);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {!known && <option value={value}>{`${value} (not available)`}</option>}
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </div>
  );
}

function DateFilter({ id, label, range, value, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" min={range?.from} max={range?.to} value={value}
        onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

// The filters of the Explore page. Their values come from the server, so they match the dataset.
export default function SalesFilters({ datasetId, params, onChange }) {
  const { answer, error, retry } = useServerData(`/api/datasets/${datasetId}/facets`);
  if (error) return <LoadError error={error} onRetry={retry} />;
  if (!answer) return <p role="status">Loading filters...</p>;

  const { categories, products, cities, dateRange } = answer.data;
  const valueOf = (name) => params.get(name) ?? "";
  const categoryId = valueOf("categoryId");
  const visibleProducts = products.filter((product) => categoryId === "" || product.categoryId === categoryId);

  return (
    <section aria-label="Filters">
      <div className="fields">
        <DateFilter id="from" label="From" range={dateRange} value={valueOf("from")}
          onChange={(from) => onChange({ from })} />
        <DateFilter id="to" label="To" range={dateRange} value={valueOf("to")}
          onChange={(to) => onChange({ to })} />
      </div>
      <div className="fields">
        {/* The chosen product may not belong to the new category, so it is cleared. */}
        <SelectFilter id="category" label="Category" allLabel="All categories" options={categories}
          value={categoryId} onChange={(value) => onChange({ categoryId: value, productId: "" })} />
        <SelectFilter id="product" label="Product" allLabel="All products" options={visibleProducts}
          value={valueOf("productId")} onChange={(productId) => onChange({ productId })} />
        <SelectFilter id="city" label="City" allLabel="All cities"
          options={cities.map((city) => ({ id: city, name: city }))}
          value={valueOf("city")} onChange={(city) => onChange({ city })} />
      </div>
    </section>
  );
}
