import { HttpError } from '@repo/utilities/errors';

/** Whether MongoDB refused a write because a unique index already holds the value. */
export function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 11000;
}

/** Runs a write, answering a clash with a unique index as a 409 with `message`. */
export async function conflictOnDuplicate<T>(message: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new HttpError(409, message, { cause: error });
    throw error;
  }
}
