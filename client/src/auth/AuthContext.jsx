import { createContext, useContext, useState } from "react";
import { request } from "../api/request.js";

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

// Remembers who is logged in and gives this information to all pages.
// The token stays only in memory, so reloading the page logs the user out.
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);

  async function logIn(email, password) {
    const { data } = await request("/api/tokens", { method: "POST", body: { email, password } });
    const me = await request("/api/me", { token: data.token });
    setSession({ token: data.token, user: me.data });
  }

  async function logOut() {
    const { token } = session;
    setSession(null);
    // If this request fails, the token still expires on the server after one hour.
    await request("/api/tokens/current", { method: "DELETE", token }).catch(() => {});
  }

  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, logIn, logOut }}>
      {children}
    </AuthContext.Provider>
  );
}
