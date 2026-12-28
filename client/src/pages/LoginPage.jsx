import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

export default function LoginPage() {
  const { user, logIn } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  // After login, go to the page the user wanted to open.
  if (user) return <Navigate to={location.state?.from ?? "/datasets"} replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSending(true);
    try {
      await logIn(email, password);
    } catch (failure) {
      setError(failure.message);
      setPassword("");
      setSending(false);
    }
  }

  return (
    <main>
      <h1>Log in</h1>
      <form onSubmit={handleSubmit}>
        <p>
          <label htmlFor="email">Email</label>{" "}
          <input id="email" type="email" autoComplete="username" required
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </p>
        <p>
          <label htmlFor="password">Password</label>{" "}
          <input id="password" type="password" autoComplete="current-password" required
            value={password} onChange={(event) => setPassword(event.target.value)} />
        </p>
        <button type="submit" disabled={sending}>{sending ? "Logging in..." : "Log in"}</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
