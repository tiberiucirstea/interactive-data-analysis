import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

// Shared frame: the title and the menu stay, Outlet shows the current page.
export default function Layout() {
  const { user, logOut } = useAuth();

  return (
    <>
      <header>
        <p>Interactive Data Analysis</p>
        <nav aria-label="Main menu">
          <NavLink to="/datasets">Datasets</NavLink>{" | "}
          <NavLink to="/analyses">My analyses</NavLink>{" | "}
          {user.role === "admin" && <><NavLink to="/admin">Admin</NavLink>{" | "}</>}
          <span>{user.displayName}</span>{" "}
          <button type="button" onClick={logOut}>Log out</button>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
