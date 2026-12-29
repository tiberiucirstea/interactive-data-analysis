import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

// Shows the pages inside it only to logged-in users and, if a role is given, only to that role.
// This is for convenience: the server checks the permissions again on every request.
export default function RequireUser({ role }) {
  const { user, loggedOut } = useAuth();
  const location = useLocation();

  // After login the user returns to this page, except after Log out: the next user starts from the datasets.
  if (!user) {
    const from = loggedOut ? undefined : location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  if (role && user.role !== role) return <Navigate to="/datasets" replace />;
  return <Outlet />;
}
