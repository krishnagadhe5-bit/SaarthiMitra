export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  /** True when the request never reached the server (no internet / timeout / server down). */
  isNetworkError: boolean;

  constructor(message: string, status: number, code: string, details?: unknown, isNetworkError = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}
