export const sendError = (res, status, code, message) =>
  res.status(status).json({ error: { code, message } });

// An error that the error handler turns into a response with this status and code.
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
