import { HttpError } from '@repo/utilities/errors';
import type { $ZodError } from 'zod/v4/core';
import logger from '../logger.js';

/**
 * The hook for a route's `zValidator`: a request that doesn't fit the schema gets a 400 with
 * `message`. With `logAs`, the reason is logged after it, as "Invalid part data provided: ...".
 */
export function invalid(
  message: string | ((error: $ZodError) => string),
  logAs?: string,
): (result: { success: true } | { success: false; error: $ZodError }) => void {
  return (result) => {
    if (result.success) return;
    if (logAs) logger.error(logAs, result.error.message);
    throw new HttpError(400, typeof message === 'function' ? message(result.error) : message);
  };
}
