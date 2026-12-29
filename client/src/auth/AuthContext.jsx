import { createContext, useCallback, useContext, useState } from "react";
import { request } from "../api/request.js";

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

// Remembers who is logged in and gives this information to all pages.
// The token stays only in memory, so reloading the page logs the user out.
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  // True after the user presses Log out, but not after the session expires.
  const [loggedOut, setLoggedOut] = useState(false);

  async function logIn(email, password) {
    const { data } = await request("/api/tokens", { method: "POST", body: { email, password } });
    const me = await request("/api/me", { token: data.token });
    setLoggedOut(false);
    setSession({ token: data.token, user: me.data });
  }

  // Sends a request as the logged-in user. If the session has expired, the user is logged out.
  const token = session?.token;
  const authRequest = useCallback(async (path, options) => {
    try {
      return await request(path, { ...options, token });
    } catch (error) {
      if (error.status === 401) setSession(null);
      throw error;
    }
  }, [token]);

  async function logOut() {
    setLoggedOut(true);
    setSession(null);
    // If this request fails, the token still expires on the server after one hour.
    await request("/api/tokens/current", { method: "DELETE", token }).catch(() => {});
  }

  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, loggedOut, logIn, logOut, authRequest }}>
      {children}
    </AuthContext.Provider>
  );
}
