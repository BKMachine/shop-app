import { HttpError } from '@repo/utilities/errors';
import DeviceService from '../../../database/lib/device/device_service.js';
import ReviewService from '../../../database/lib/review/review_service.js';
import logger from '../../../logger.js';
import { isPrivateIp } from '../../../utilities/ip.js';
import type { DeviceDoc } from '../../context.js';
import { emitDeviceChanged, liveSocketDeviceIds } from '../../sockets.js';

type DeviceSettingsChange = Parameters<typeof DeviceService.updateDeviceSettings>[1];

/**
 * A device as the app sees it: `isLan` is true for a request from the shop network, or when the
 * device is flagged as LAN in the database (an override for a device reaching in from outside).
 */
function forClient(device: DeviceFields | { toObject(): DeviceFields }, clientIp: string | null) {
  const fields = 'toObject' in device ? device.toObject() : device;
  return { ...fields, isLan: Boolean(fields.isLan) || isPrivateIp(clientIp) };
}

/** A device for the admin's list, marked when its last request came from off site. */
function forAdmin(device: { toObject(): DeviceFields; lastIp?: string | null }) {
  return { ...device.toObject(), offSite: Boolean(device.lastIp) && !isPrivateIp(device.lastIp) };
}

/** Adds a new device, which waits for an admin to approve it in Review. */
async function register(
  data: { deviceId: string; displayName: string; deviceType: DeviceFields['deviceType'] },
  request: { clientIp: string | null; userAgent: string | null },
) {
  const existing = await DeviceService.findDeviceById(data.deviceId);
  if (existing) throw new HttpError(409, 'This device is already registered.');

  const device = await DeviceService.addDevice({
    deviceId: data.deviceId,
    displayName: data.displayName,
    deviceType: data.deviceType,
    isAdmin: false,
    isLan: false,
    canViewReports: false,
    canReview: false,
    // It waits for an admin, who sees it in Review and in Settings, Devices.
    approved: false,
    readOnly: false,
    blocked: false,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    lastIp: request.clientIp,
    lastUserAgent: request.userAgent,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await ReviewService.raiseDeviceReview(device);
  logger.info(
    `Device registered, waiting for approval: ${device.displayName} (${request.clientIp})`,
  );
  return forClient(device, request.clientIp);
}

/** Every device with its IP and browser, for the admin's list. */
async function listForAdmin() {
  const devices = await DeviceService.listDevices();
  return devices.map(forAdmin);
}

/**
 * The open websocket connections: how many each registered device has (one per open page), and
 * how many come from pages that aren't a registered device. A page sends its device id when it
 * connects, so one registered since is matched here, at the time of asking.
 */
async function connections(): Promise<DeviceConnections> {
  const claimed = liveSocketDeviceIds();
  const ids = [...new Set(claimed.filter((id): id is string => id !== null))];
  const known = new Map(
    (await DeviceService.findDevicesByIds(ids)).map((device) => [
      device.deviceId,
      String(device._id),
    ]),
  );

  const devices: Record<string, number> = {};
  let anonymous = 0;
  for (const deviceId of claimed) {
    const id = deviceId === null ? undefined : known.get(deviceId);
    if (id) devices[id] = (devices[id] ?? 0) + 1;
    else anonymous += 1;
  }
  return { devices, anonymous };
}

/**
 * An admin's change to a device. Approving it, or blocking one still waiting, answers its review.
 * Null when there is no such device.
 */
async function updateSettings(
  id: string,
  change: DeviceSettingsChange,
  admin: { deviceId: string; device: DeviceDoc },
) {
  if (change.blocked) {
    if (id === admin.deviceId) throw new HttpError(400, 'A device cannot block itself.');
    const target = await DeviceService.findDeviceByDbId(id);
    if (target?.isAdmin) throw new HttpError(400, 'An admin device cannot be blocked.');
  }
  if (change.readOnly) {
    if (id === admin.deviceId) throw new HttpError(400, 'A device cannot make itself view only.');
    const target = await DeviceService.findDeviceByDbId(id);
    if (target?.isAdmin) throw new HttpError(400, 'An admin device cannot be view only.');
  }

  const device = await DeviceService.updateDeviceSettings(id, change);
  if (!device) return null;
  logger.info(
    `Device ${device.displayName} (${id}) changed by ${admin.device.displayName}: ` +
      JSON.stringify(change),
  );
  if (change.approved || (change.blocked && !device.approved)) {
    await ReviewService.closeDeviceReview(
      id,
      Boolean(change.approved),
      { deviceId: admin.deviceId, displayName: admin.device.displayName },
      device.displayName,
    );
  }
  emitDeviceChanged(device.deviceId);
  return forAdmin(device);
}

export default {
  forClient,
  register,
  listForAdmin,
  connections,
  updateSettings,
};
