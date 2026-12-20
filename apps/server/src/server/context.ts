import { STATUS_CODES } from 'node:http';
import { getConnInfo } from '@hono/node-server/conninfo';
import { HttpError } from '@repo/utilities/errors';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode, StatusCode } from 'hono/utils/http-status';
import type { HydratedDocument } from 'mongoose';
import { normalizeIp } from '../utilities/ip.js';

export type DeviceDoc = HydratedDocument<DeviceFields>;

/** What `requireKnownDevice` learns about the request it let through. */
export type DeviceRequestContext = {
  /**
   * Client-supplied device identifier from the `X-Device-Id` header. This is the external
   * registration identifier, not the Mongo document `_id`.
   */
  deviceId: string | null;
  /** Best-effort client IP, as `getClientIp` resolves it. */
  clientIp: string | null;
  /** The user agent the request was sent with. */
  userAgent: string | null;
};

/** Set by `requireKnownDevice`, so present on every route that runs it. */
export type KnownDeviceVariables = {
  /** The device document the `X-Device-Id` header names. */
  device: DeviceDoc;
  /** The device's database id (from `device._id`), which audits record, not the header value. */
  deviceId: string;
  deviceContext: DeviceRequestContext;
};

export type AppEnv = { Variables: Partial<KnownDeviceVariables> };

/** A router for part of the API. Not strict, so a trailing slash still reaches the route. */
export function createRouter() {
  return new Hono<AppEnv>({ strict: false });
}

/** Answers with only a status, as Express's `res.sendStatus` did: its name as the text body. */
export function sendStatus(c: Context, status: StatusCode): Response {
  if (status === 204 || status === 304) return c.body(null, status);
  return c.text(STATUS_CODES[status] ?? String(status), status as ContentfulStatusCode);
}

/** The largest JSON body accepted, as express.json() allowed. */
export const JSON_BODY_LIMIT_BYTES = 100 * 1024;

function isJsonRequest(c: Context): boolean {
  const mediaType = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
  return /^application\/([\w.-]+\+)?json$/.test(mediaType ?? '');
}

/**
 * Refuses a JSON body over 100kb, as express.json() did. Routes read the body through their
 * validators; other content types (uploads) set their own limits.
 */
export function jsonBodyLimit(): MiddlewareHandler {
  const limit = bodyLimit({
    maxSize: JSON_BODY_LIMIT_BYTES,
    onError: () => {
      throw new HttpError(413, 'Request body too large');
    },
  });
  return (c, next) => (isJsonRequest(c) ? limit(c, next) : next());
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

/**
 * The client's address, as Express's `req.ip` gave it: in production the first address in
 * X-Forwarded-For (the reverse proxy's view of the client), else the socket's peer.
 */
export function getClientIp(c: Context): string | null {
  const ip = forwardedFor(c)[0] ?? socketAddress(c);
  return ip ? normalizeIp(ip) : null;
}

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    // No socket: the request came from app.request(), in a test.
    return undefined;
  }
}

/**
 * The origin the client used, as `${req.protocol}://${req.get('host')}` gave it: in production
 * the protocol is the reverse proxy's X-Forwarded-Proto.
 */
export function getRequestOrigin(c: Context): string {
  const forwardedProto =
    process.env.NODE_ENV === 'production'
      ? c.req.header('x-forwarded-proto')?.split(',')[0]?.trim()
      : undefined;
  const protocol = forwardedProto || new URL(c.req.url).protocol.replace(/:$/, '');
  return `${protocol}://${c.req.header('host')}`;
}
