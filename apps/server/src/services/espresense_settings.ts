import * as mqtt from 'mqtt';

/**
 * ESPresense device settings: retained JSON on espresense/settings/<setting id>/config, e.g.
 * {"id": "phone:dave", "name": "Dave's Phone", "rssi@1m": -78}. Every node reads them, so
 * changing one here changes how all nodes see that device.
 */

export const SETTINGS_FILTER = 'espresense/settings/+/config';
/** The broker sends every retained setting straight after subscribing; this is plenty. */
const COLLECT_MS = 1500;

export interface DeviceSetting {
  /** The id in the topic, e.g. iBeacon:<uuid>-<major>-<minor>. */
  settingId: string;
  config: Record<string, unknown>;
}

/** One retained setting message, or null if it isn't one (or was cleared). */
export function parseSetting(topic: string, payload: string): DeviceSetting | null {
  const parts = topic.split('/');
  if (parts.length !== 4 || parts[0] !== 'espresense' || parts[1] !== 'settings') return null;
  if (parts[3] !== 'config' || !parts[2]) return null;
  try {
    const config: unknown = JSON.parse(payload);
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
    return { settingId: parts[2], config: config as Record<string, unknown> };
  } catch {
    return null;
  }
}

/** The setting for a device: the one that gives it its id (phone:dave), or one stored under it. */
export function findSetting(settings: DeviceSetting[], deviceId: string) {
  return (
    settings.find((setting) => setting.config.id === deviceId) ??
    settings.find((setting) => setting.settingId === deviceId)
  );
}

/** The config with rssi@1m set, or taken out (back to the node's default) when null. */
export function withCalibration(config: Record<string, unknown>, rssiAt1m: number | null) {
  const { 'rssi@1m': _old, ...rest } = config;
  return rssiAt1m === null ? rest : { ...rest, 'rssi@1m': rssiAt1m };
}

/**
 * Sets (or clears) a named device's rssi@1m: the signal every node should expect from it at 1 m.
 * Keeps the rest of its setting. Null if the device has no setting, so nothing was changed.
 */
export async function calibrateDevice(
  url: string,
  deviceId: string,
  rssiAt1m: number | null,
): Promise<DeviceSetting | null> {
  const client = await mqtt.connectAsync(url, { connectTimeout: 5000, reconnectPeriod: 0 });
  try {
    const settings: DeviceSetting[] = [];
    client.on('message', (topic, payload, packet) => {
      if (!packet.retain) return;
      const setting = parseSetting(topic, payload.toString());
      if (setting) settings.push(setting);
    });
    await client.subscribeAsync(SETTINGS_FILTER);
    await new Promise((resolve) => setTimeout(resolve, COLLECT_MS));
    const found = findSetting(settings, deviceId);
    if (!found) return null;
    const config = withCalibration(found.config, rssiAt1m);
    await client.publishAsync(
      `espresense/settings/${found.settingId}/config`,
      JSON.stringify(config),
      {
        qos: 1,
        retain: true,
      },
    );
    return { settingId: found.settingId, config };
  } finally {
    await client.endAsync();
  }
}
