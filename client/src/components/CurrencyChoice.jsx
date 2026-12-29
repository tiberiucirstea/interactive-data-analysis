import LoadError from "./LoadError.jsx";

// Chooses the currency of all amounts on the page and says which exchange rate is used.
export default function CurrencyChoice({ currency, onChange }) {
  const { chosen, money, loading, error, retry } = currency;
  return (
    <div>
      <div className="fields">
        <div className="field">
          <label htmlFor="currency">Currency</label>
          <select id="currency" value={chosen} onChange={(event) => onChange({ currency: event.target.value })}>
            <option value="RON">RON</option>
            <option value="EUR">EUR</option>
          </select>
        </div>
        <span role="status">
          {loading && "Loading the exchange rate..."}
          {money.currency === "EUR" && `1 RON = ${money.rate} EUR (${money.date})`}
          {error && "The amounts are shown in RON."}
        </span>
      </div>
      {error && <LoadError error={error} onRetry={retry} />}
    </div>
  );
}
