import { statSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context, MiddlewareHandler } from 'hono';

/** The weak ETag express.static (serve-static) gave a file, from its size and modified time. */
export function fileEtag(stats: { size: number; mtime: Date }): string {
  return `W/"${stats.size.toString(16)}-${stats.mtime.getTime().toString(16)}"`;
}

/** Whether the client's cached copy is still current, as Express's `fresh` decided it. */
export function isFresh(c: Context, headers: Headers): boolean {
  const noneMatch = c.req.header('if-none-match');
  const modifiedSince = c.req.header('if-modified-since');
  if (!noneMatch && !modifiedSince) return false;
  if (/(?:^|,)\s*no-cache\s*(?:,|$)/.test(c.req.header('cache-control') ?? '')) return false;

  if (noneMatch && noneMatch !== '*') {
    const etag = headers.get('ETag');
    const strip = (tag: string) => tag.trim().replace(/^W\//, '');
    if (!etag || !noneMatch.split(',').some((tag) => strip(tag) === strip(etag))) return false;
  }

  if (modifiedSince) {
    const lastModified = Date.parse(headers.get('Last-Modified') ?? '');
    const since = Date.parse(modifiedSince);
    if (Number.isNaN(lastModified) || Number.isNaN(since) || lastModified > since) return false;
  }

  return true;
}

/** A path with a segment that starts with a dot, which express.static would not serve. */
function hasDotSegment(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}

/**
 * Serves files with serveStatic, adding what express.static did that it doesn't: a weak ETag,
 * `Cache-Control: public, max-age=0` so browsers check back each time, a 304 when their copy is
 * current, and leaving dotfiles alone. A file that isn't there falls through to the next handler.
 *
 * `prefix` is the path the files are mounted at, which isn't part of their path under `root`;
 * `path` serves that one file whatever the request's path.
 */
export function staticFiles(options: {
  root?: string;
  prefix?: string;
  path?: string;
}): MiddlewareHandler {
  const { prefix } = options;
  const serve = serveStatic({
    root: options.root,
    path: options.path,
    rewriteRequestPath: prefix ? (path) => path.slice(prefix.length) || '/' : undefined,
    onFound: (filePath, c) => {
      const stats = statSync(filePath);
      c.header('Cache-Control', 'public, max-age=0');
      c.header('ETag', fileEtag(stats));
      c.header('Accept-Ranges', 'bytes');
    },
  });

  return async (c, next) => {
    if (!options.path && hasDotSegment(c.req.path)) return next();

    const response = await serve(c, next);
    if (!(response instanceof Response) || response.status !== 200) return response;
    if (!isFresh(c, response.headers)) return response;

    await response.body?.cancel();
    const headers = new Headers();
    for (const name of ['Cache-Control', 'ETag', 'Last-Modified']) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(null, { status: 304, headers });
  };
}
