import { Link } from "react-router-dom";

// Catalogue of datasets. For now, one link to the sample data.
export default function DatasetsPage() {
  return (
    <>
      <h1>Datasets</h1>
      <Link to="/datasets/1">Sample dataset</Link>
    </>
  );
}
