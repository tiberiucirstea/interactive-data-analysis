import { useState } from "react";
import CityFilter from "./components/CityFilter.jsx";
import SalesTable from "./components/SalesTable.jsx";
import { sampleSales } from "./fixtures/sampleSales.js";

// Each city once, in alphabetical order.
const cities = [...new Set(sampleSales.map((sale) => sale.city))].sort();

// Main page: remembers the chosen city and shows the matching sales.
export default function App() {
  const [city, setCity] = useState("");
  const visibleSales = sampleSales.filter((sale) => city === "" || sale.city === city);

  return (
    <main>
      <h1>Interactive Data Analysis</h1>
      <CityFilter cities={cities} value={city} onChange={setCity} />
      <SalesTable sales={visibleSales} />
    </main>
  );
}
