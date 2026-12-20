import { HttpError } from '@repo/utilities/errors';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

/** What the app keeps on each request's context. */
export type AppEnv = {
  Variables: {
    /** The parsed JSON body, or undefined when the request didn't send JSON. */
    body: unknown;
  };
};

/** The largest JSON body accepted, as express.json() allowed. */
export const JSON_BODY_LIMIT_BYTES = 100 * 1024;

function isJsonRequest(c: Context): boolean {
  const mediaType = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

/**
 * Parses a JSON request body into `c.var.body`, leaving it undefined for any other content type,
 * as express.json() left `req.body`. An empty body reads as `{}`.
 */
export function jsonBody(): MiddlewareHandler<AppEnv> {
  const limit = bodyLimit({
    maxSize: JSON_BODY_LIMIT_BYTES,
    onError: () => {
      throw new HttpError(413, 'Request body too large');
    },
  });

  return async (c, next) => {
    c.set('body', undefined);
    if (!isJsonRequest(c)) return next();

    return limit(c, async () => {
      const text = await c.req.text();
      try {
        c.set('body', text ? JSON.parse(text) : {});
      } catch (error) {
        throw new HttpError(400, 'Request body is not valid JSON', { cause: error });
      }
      await next();
    });
  };
}

/**
 * The addresses in X-Forwarded-For, client first, as Express listed them in `req.ips` with
 * `trust proxy` on. Empty outside production, where Express didn't trust the header.
 */
export function forwardedFor(c: Context): string[] {
  if (process.env.NODE_ENV !== 'production') return [];
  return (c.req.header('x-forwarded-for') ?? '')
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
}
