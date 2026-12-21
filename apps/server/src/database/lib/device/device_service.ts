import { normalizeIp } from '../../../utilities/ip.js';
import Device, { type DeviceDoc } from './device_model.js';

async function findDeviceById(deviceId: string): Promise<DeviceDoc | null> {
  return Device.findOne({ deviceId }).exec();
}

async function findDeviceByDbId(id: string): Promise<DeviceDoc | null> {
  return Device.findById(id).exec();
}

/** The registered devices among these device ids (the ids pages send, not database ids). */
async function findDevicesByIds(deviceIds: string[]): Promise<DeviceDoc[]> {
  if (deviceIds.length === 0) return [];
  return Device.find({ deviceId: { $in: deviceIds } }).exec();
}

async function findByIp(ip: string): Promise<DeviceDoc | null> {
  return Device.findOne({ lastIp: normalizeIp(ip) }).exec();
}

function updateDevice(deviceId: string, update: Partial<DeviceFields>): void {
  void Device.updateOne({ deviceId }, { $set: update }).exec();
}

/** Every device, most recently seen first, for the admin's device list. */
async function listDevices(): Promise<DeviceDoc[]> {
  return Device.find().sort({ lastSeenAt: -1 }).exec();
}

/** Changes a device by its database id; null when there is no such device. */
async function updateDeviceSettings(
  id: string,
  update: DeviceSettingsUpdate,
): Promise<DeviceDoc | null> {
  return Device.findByIdAndUpdate(id, { $set: update }, { new: true }).exec();
}

async function addDevice(data: DeviceCreate): Promise<DeviceDoc> {
  const device = new Device(data);
  await device.save();
  return device;
}

export default {
  findDeviceById,
  findDeviceByDbId,
  findDevicesByIds,
  findByIp,
  updateDevice,
  listDevices,
  updateDeviceSettings,
  addDevice,
};
