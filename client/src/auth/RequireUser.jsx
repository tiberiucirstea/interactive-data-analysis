import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

// Shows the pages inside it only to logged-in users and, if a role is given, only to that role.
// This is for convenience: the server checks the permissions again on every request.
export default function RequireUser({ role }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (role && user.role !== role) return <Navigate to="/datasets" replace />;
  return <Outlet />;
}
