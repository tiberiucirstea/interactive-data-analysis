export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Sends a request to the server and returns the JSON answer, or null when it is empty.
// Every failure becomes an ApiError with a message that can be shown to the user.
export async function request(path, { method = "GET", body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "network_error", "The server cannot be reached. Try again.");
  }

  if (response.status === 204) return null;
  const answer = await response.json().catch(() => null);
  if (!response.ok || answer === null) {
    const { code = "unknown_error", message = "Something went wrong. Try again." } = answer?.error ?? {};
    throw new ApiError(response.status, code, message);
  }
  return answer;
}
