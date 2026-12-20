import { HttpError } from '@repo/utilities/errors';
import logger from '../../../logger.js';
import { calibrateDevice } from '../../../services/espresense_settings.js';

/**
 * Sets the signal every node should expect from an ESPresense device at 1 m (null for the
 * node's default). Null when the device has no setting to change.
 */
async function calibrate(deviceId: string, rssiAt1m: number | null) {
  const url = process.env.MQTT_URL;
  if (!url) throw new HttpError(503, 'No MQTT broker set (MQTT_URL).', { expose: true });

  const saved = await calibrateDevice(url, deviceId, rssiAt1m);
  if (saved) logger.info(`Presence: ${deviceId} rssi@1m set to ${rssiAt1m ?? 'default'}`);
  return saved;
}

export default {
  calibrate,
};
