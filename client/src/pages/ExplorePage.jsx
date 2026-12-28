import { useState } from "react";
import CityFilter from "../components/CityFilter.jsx";
import SalesTable from "../components/SalesTable.jsx";
import SimilarWeeks from "../components/SimilarWeeks.jsx";
import { sampleSales } from "../fixtures/sampleSales.js";

// Each city once, in alphabetical order.
const cities = [...new Set(sampleSales.map((sale) => sale.city))].sort();

// Remembers the chosen city and shows the matching sales.
export default function ExplorePage() {
  const [city, setCity] = useState("");
  const visibleSales = sampleSales.filter((sale) => city === "" || sale.city === city);

  return (
    <>
      <h1>Explore sales</h1>
      <CityFilter cities={cities} value={city} onChange={setCity} />
      <SalesTable sales={visibleSales} />
      <SimilarWeeks />
    </>
  );
}
