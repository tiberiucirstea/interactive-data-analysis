import SalesTable from "./components/SalesTable.jsx";
import { sampleSales } from "./fixtures/sampleSales.js";

// Main page: the title and the sales table.
export default function App() {
  return (
    <main>
      <h1>Interactive Data Analysis</h1>
      <SalesTable sales={sampleSales} />
    </main>
  );
}
