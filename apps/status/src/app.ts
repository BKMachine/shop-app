import * as database from './database/index.js';
import logger from './logger.js';
import * as arduino from './machines/Arduino/arduino_polling.js';
import * as mqtt from './machines/Focas/mqtt.js';
import * as serial from './machines/Haas/serial.js';
import * as machines from './machines/index.js';
import * as mtconnect from './machines/MTConnect/mtconnect_polling.js';
import { loadMachineStateSnapshot, saveMachineStateSnapshot } from './machines/state_cache.js';
import * as presence from './presence/index.js';
import * as server from './server/index.js';
import * as influx from './timeseries/influx.js';
import { startRecordingPartsMade, stopRecordingPartsMade } from './timeseries/partsMade.js';

const HAAS_SERIAL_ENABLED = process.env.HAAS_SERIAL_ENABLED === 'true';
// Saved as it runs too, so a crash doesn't lose the day's part counts.
const SAVE_INTERVAL_MS = 60000;

let saveTimer: NodeJS.Timeout | undefined;

export async function start(): Promise<void> {
  await database.connect();
  const seedStates = await loadMachineStateSnapshot();
  await machines.loadMachines(seedStates);
  machines.startSync();
  await influx.connect().catch((err) => {
    logger.error('Failed to connect to InfluxDB:', err);
  });
  startRecordingPartsMade();
  mqtt.connect();
  presence.start();
  arduino.start();
  mtconnect.start();
  if (HAAS_SERIAL_ENABLED) serial.start();
  saveTimer = setInterval(
    () => saveMachineStateSnapshot(machines.listMachineStateEntries()),
    SAVE_INTERVAL_MS,
  );
  server.start();
}

export async function stop(): Promise<void> {
  await server.stop();
  machines.stopSync();
  if (HAAS_SERIAL_ENABLED) serial.stop();
  mtconnect.stop();
  arduino.stop();
  mqtt.disconnect();
  presence.stop();
  clearInterval(saveTimer);
  stopRecordingPartsMade();
  await saveMachineStateSnapshot(machines.listMachineStateEntries());
  await influx.disconnect();
  await database.disconnect();
}
