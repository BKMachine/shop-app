import { EventEmitter } from 'node:events';
import * as mqtt from 'mqtt';
import logger from '../logger.js';
import { PresenceState } from './presence_state.js';

/**
 * Presence sensors for the shop map: ESPresense nodes and our radar sensors, read from MQTT.
 * Sends a snapshot whenever anything changes, at most once a second. Where each sensor sits on
 * the floor plan is kept by the main server, as it needs an admin to change it.
 */

const TOPICS = [
  'espresense/rooms/+/+',
  'espresense/devices/+/+',
  // Devices given a name, which makes them known.
  'espresense/settings/+/config',
  'presence/+/+',
];
const EMIT_EVERY_MS = 1000;
const PRUNE_EVERY_MS = 5000;

export const presenceEvents = new EventEmitter<{ snapshot: [PresenceSnapshot] }>();

const state = new PresenceState();
let client: mqtt.MqttClient | undefined;
let pruneTimer: NodeJS.Timeout | undefined;
let emitTimer: NodeJS.Timeout | undefined;
let lastEmit = 0;
let lastBrokerError: string | null = null;

export function start(): void {
  if (!process.env.MQTT_URL) throw new Error('Missing MQTT_URL environment variable.');
  client = mqtt.connect(process.env.MQTT_URL);
  client.on('connect', () => {
    lastBrokerError = null;
    logger.info('Presence: connected to MQTT broker');
    client?.subscribe(TOPICS, (err) => {
      if (err) logger.error(`Presence: failed to subscribe: ${err.message}`);
    });
  });
  client.on('error', (error) => {
    if (error.message === lastBrokerError) return;
    lastBrokerError = error.message;
    logger.error(`Presence: MQTT client error: ${error.message}`);
  });
  client.on('message', (topic, message) => {
    if (state.handle(topic, message.toString())) scheduleEmit();
  });
  pruneTimer = setInterval(() => {
    if (state.prune()) scheduleEmit();
  }, PRUNE_EVERY_MS);
}

export function stop(): void {
  clearInterval(pruneTimer);
  clearTimeout(emitTimer);
  emitTimer = undefined;
  client?.end();
  client = undefined;
}

export function snapshot(): PresenceSnapshot {
  return state.snapshot();
}

/** Sends a snapshot now, or once a second has passed since the last one. */
function scheduleEmit(): void {
  if (emitTimer) return;
  const wait = Math.max(0, lastEmit + EMIT_EVERY_MS - Date.now());
  emitTimer = setTimeout(() => {
    emitTimer = undefined;
    lastEmit = Date.now();
    presenceEvents.emit('snapshot', snapshot());
  }, wait);
}
