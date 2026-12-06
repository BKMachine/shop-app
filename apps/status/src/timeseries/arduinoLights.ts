import { Point } from '@influxdata/influxdb-client';
import { writePoints } from './influx.js';

const MEASUREMENT = 'arduino_lights';

/**
 * Records an Arduino's lights and counters when they change, or that the board stopped answering
 * (no reading). With the board's own green counters, every run, hold and stop can be rebuilt
 * afterwards with exact times, which the 5-second polls alone can't give.
 */
export function storeArduinoLights(
  machine: { id: string; name: string },
  reading: ArduinoResponse | null,
  timestamp: Date,
): void {
  writePoints([arduinoLightsPoint(machine, reading, timestamp)]);
}

export function arduinoLightsPoint(
  machine: { id: string; name: string },
  reading: ArduinoResponse | null,
  timestamp: Date,
): Point {
  const point = new Point(MEASUREMENT)
    .tag('dev', process.env.NODE_ENV !== 'production' ? 'dev' : 'prod')
    .tag('name', machine.name)
    .tag('id', machine.id)
    .timestamp(timestamp)
    .booleanField('reachable', reading !== null);
  if (!reading) return point;

  point
    .booleanField('green', reading.green)
    .booleanField('yellow', reading.yellow)
    .booleanField('red', reading.red);
  // Older firmware sends only the lights.
  if (isCount(reading.greenStarts)) point.intField('greenStarts', reading.greenStarts);
  if (isCount(reading.greenMs)) point.intField('greenMs', reading.greenMs);
  if (isCount(reading.uptimeMs)) point.intField('uptimeMs', reading.uptimeMs);
  return point;
}

/** Records a part worked out from an Arduino machine's runs, production or setup. */
export function storeArduinoPart(machine: { id: string; name: string }, part: DerivedCycle): void {
  writePoints([arduinoPartPoint(machine, part)]);
}

export function arduinoPartPoint(machine: { id: string; name: string }, part: DerivedCycle): Point {
  const point = new Point('arduino_parts')
    .tag('dev', process.env.NODE_ENV !== 'production' ? 'dev' : 'prod')
    .tag('name', machine.name)
    .tag('id', machine.id)
    .tag('confidence', part.confidence)
    .timestamp(new Date(part.endedAt))
    .intField('ms', Math.round(part.ms))
    .intField('runCount', part.runs.length)
    .stringField('runs', part.runs.map((ms) => Math.round(ms)).join(','))
    .booleanField('production', part.production);
  if (part.reason) point.stringField('reason', part.reason);
  return point;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}
