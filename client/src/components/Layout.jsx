import { NavLink, Outlet } from "react-router-dom";

// Shared frame: the title and the menu stay, Outlet shows the current page.
export default function Layout() {
  return (
    <>
      <header>
        <p>Interactive Data Analysis</p>
        <nav aria-label="Main menu">
          <NavLink to="/datasets">Datasets</NavLink>{" | "}
          <NavLink to="/analyses">My analyses</NavLink>{" | "}
          <NavLink to="/admin">Admin</NavLink>{" | "}
          <NavLink to="/login">Log out</NavLink>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
