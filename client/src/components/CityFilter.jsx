// Lets the user choose one city or all cities. An empty value means "all".
export default function CityFilter({ cities, value, onChange }) {
  return (
    <div>
      <label htmlFor="city-filter">City</label>{" "}
      <select id="city-filter" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All cities</option>
        {cities.map((city) => (
          <option key={city} value={city}>{city}</option>
        ))}
      </select>
    </div>
  );
}
