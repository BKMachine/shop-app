/**
 * An error a request handler throws to answer with a given status. Its message is sent to the
 * client only when `expose` is set, which it is by default for statuses below 500.
 */
export class HttpError extends Error {
  status: number;

  code?: string;

  expose: boolean;

  constructor(
    status: number,
    message: string,
    options?: ErrorOptions & { expose?: boolean; code?: string },
  ) {
    super(message, options);
    this.name = 'HttpError';
    this.status = status;
    this.code = options?.code;
    this.expose = options?.expose ?? status < 500;
  }
}

/** The message of anything thrown: an Error, a string, or an object with a string `message`. */
export function getErrorMessage(error: unknown, fallback = 'Unknown error'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (typeof error === 'object' && error && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}
