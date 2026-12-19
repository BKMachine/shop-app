import type http from 'node:http';
import { Server } from 'socket.io';
import DeviceService from '../database/lib/device/device_service.js';
import logger from '../logger.js';
import {
  activeWebSocketConnections,
  normalizeSocketDeviceDisplayName,
  webSocketConnectionsTotal,
} from '../metrics.js';
import { SERVER_VERSION } from '../version.js';

let io: Server;

function getHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0]?.trim() || undefined;
  }

  return value?.trim() || undefined;
}

function getClientIp(
  socket: Parameters<Server['on']>[1] extends (socket: infer T) => void ? T : never,
) {
  const forwardedFor = getHeaderValue(socket.handshake.headers['x-forwarded-for']);
  if (forwardedFor) {
    const forwardedIp = forwardedFor.split(',')[0]?.trim();
    if (forwardedIp) return forwardedIp;
  }

  const realIp = getHeaderValue(socket.handshake.headers['x-real-ip']);
  if (realIp) return realIp;

  return socket.handshake.address;
}

export default function (server: http.Server) {
  io = new Server(server, {
    cors: {
      origin: [process.env.BASE_URL as string],
    },
  });

  io.on('connection', (socket) => {
    activeWebSocketConnections.inc();
    const ip = getClientIp(socket);
    const auth = socket.handshake.auth as { deviceId?: unknown } | undefined;
    const deviceId =
      typeof auth?.deviceId === 'string' && auth.deviceId.trim() ? auth.deviceId.trim() : null;

    // Sent on every connect and reconnect: a page that sees a new id reloads into the new build.
    socket.emit('version', SERVER_VERSION);
    // Its own room, for the pings that say its settings changed. They carry no data, so a page
    // that claims another device's id learns nothing.
    if (deviceId) void socket.join(deviceRoom(deviceId));
    let displayName = ip;
    let finalized = false;

    const finalizeDisconnect = () => {
      if (finalized) {
        return;
      }

      finalized = true;
      activeWebSocketConnections.dec();
      logger.info(`SOCKET DISCONNECTED: ${displayName}`);
    };

    socket.once('disconnect', finalizeDisconnect);
    socket.once('disconnecting', finalizeDisconnect);

    (deviceId ? DeviceService.findDeviceById(deviceId) : Promise.resolve(null))
      .then((device) => device ?? DeviceService.findByIp(ip))
      .then((device) => {
        displayName = device ? device.displayName : ip;
      })
      .finally(() => {
        const metricDisplayName = normalizeSocketDeviceDisplayName(displayName);
        webSocketConnectionsTotal.inc({ device_display_name: metricDisplayName });
        logger.info(`SOCKET CONNECTED: ${displayName}`);
      });
  });
}

export function emit(event: string, data?: unknown): void {
  if (io) io.emit(event, data);
}

function deviceRoom(deviceId: string) {
  return `device:${deviceId}`;
}

/** Tells the pages open on one device (by its own deviceId) that an admin changed its settings. */
export function emitDeviceChanged(deviceId: string): void {
  if (io) io.to(deviceRoom(deviceId)).emit('deviceChanged');
}
