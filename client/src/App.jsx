import { Navigate, Route, Routes } from "react-router-dom";
import RequireUser from "./auth/RequireUser.jsx";
import Layout from "./components/Layout.jsx";
import AdminPage from "./pages/AdminPage.jsx";
import AnalysesPage from "./pages/AnalysesPage.jsx";
import DatasetsPage from "./pages/DatasetsPage.jsx";
import ExplorePage from "./pages/ExplorePage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

// Connects each address to its page. Pages inside RequireUser need a login.
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireUser />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Navigate to="/datasets" replace />} />
          <Route path="/datasets" element={<DatasetsPage />} />
          <Route path="/datasets/:datasetId" element={<ExplorePage />} />
          <Route path="/analyses" element={<AnalysesPage />} />
          <Route element={<RequireUser role="admin" />}>
            <Route path="/admin" element={<AdminPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
