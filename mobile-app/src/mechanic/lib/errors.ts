/** An error from the backend (or from local mode, which mirrors it). `status` 0 means the server could not be reached. */
export class HttpError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}
export const errorCode = (e: unknown): string | undefined => (e instanceof HttpError ? e.code : undefined);
