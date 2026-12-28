import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";

// Loads data from the server when the page opens and each time the address changes.
// While new data loads, the previous answer stays available.
export function useServerData(path) {
  const { authRequest } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ loading: true, answer: null, error: null });

  useEffect(() => {
    // An old answer that arrives late must not replace a newer one.
    let ignore = false;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    authRequest(path).then(
      (answer) => { if (!ignore) setState({ loading: false, answer, error: null }); },
      (error) => { if (!ignore) setState({ loading: false, answer: null, error }); },
    );
    return () => { ignore = true; };
  }, [authRequest, path, attempt]);

  const retry = useCallback(() => setAttempt((number) => number + 1), []);
  return { ...state, retry };
}
