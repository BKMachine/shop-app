import {
  flux,
  InfluxDB,
  type ParameterizedQuery,
  type Point,
  setLogger,
} from '@influxdata/influxdb-client';
import logger from '../logger.js';
import { storeMachineStatus } from './machineStatus.js';

const url = process.env.INFLUX_HOST || 'http://localhost:8086';
const token = process.env.INFLUX_TOKEN || '';
const org = process.env.INFLUX_ORG || 'bkmachine';
export const bucket = process.env.INFLUX_BUCKET || 'cncstatus';
const isWriteEnabled = process.env.NODE_ENV === 'production';

// The client logs its own failures to the console; this module logs them once, so keep its copies quiet.
setLogger({
  error: (message, error) => logger.debug(`InfluxDB client: ${message} ${error ?? ''}`.trim()),
  warn: (message, error) => logger.debug(`InfluxDB client: ${message} ${error ?? ''}`.trim()),
});

let influx: InfluxDB | undefined;
let statusTimer: NodeJS.Timeout;
let lastWriteFailure: string | null = null;
let lastPointsFailure: string | null = null;

/**
 * Writes points now and resolves once InfluxDB has them. Nothing is retried or buffered: the points
 * are a record to look back on, and nothing waits for them.
 */
export async function writeNow(points: Point[]): Promise<void> {
  if (!influx) throw new Error('InfluxDB is not connected');
  if (!points.length) return;
  const writeApi = influx.getWriteApi(org, bucket, 'ms', {
    batchSize: points.length + 1,
    flushInterval: 0,
    maxRetries: 0,
    maxBufferLines: points.length + 1,
  });
  writeApi.writePoints(points);
  await writeApi.close();
}

/** Writes points as events happen, in production only. A failed write is logged, not retried. */
export function writePoints(points: Point[]): void {
  if (!isWriteEnabled || !influx || !points.length) return;
  writeNow(points)
    .then(() => {
      if (lastPointsFailure) logger.info('Writing events to InfluxDB recovered');
      lastPointsFailure = null;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastPointsFailure)
        logger.error(`Failed to write events to InfluxDB: ${message}`);
      lastPointsFailure = message;
    });
}

export async function connect(): Promise<void> {
  influx = new InfluxDB({ url, token });

  // Started before checking the connection, so writing begins by itself once InfluxDB is back.
  if (isWriteEnabled) statusTimer = setInterval(writeMachineStatus, 1000 * 15);

  await preflightInflux();

  logger.info(
    `Connected to InfluxDB v2 at ${url}, org "${org}", bucket "${bucket}" (${isWriteEnabled ? 'read/write' : 'read-only'})`,
  );
}

function writeMachineStatus(): void {
  storeMachineStatus(writeNow)
    .then(() => {
      if (lastWriteFailure) logger.info('Writing machine status to InfluxDB recovered');
      lastWriteFailure = null;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastWriteFailure) {
        logger.error(`Failed to write machine status to InfluxDB: ${message}`);
      }
      lastWriteFailure = message;
    });
}

export async function disconnect(): Promise<void> {
  if (statusTimer) clearInterval(statusTimer);
  influx = undefined;
}

/** Runs a Flux query. Build it with the client's `flux` template so values are escaped. */
export async function queryRows(
  query: string | ParameterizedQuery,
): Promise<Record<string, unknown>[]> {
  if (!influx) {
    throw new Error('InfluxDB is not connected');
  }
  return influx.getQueryApi(org).collectRows<Record<string, unknown>>(query);
}

/** Reads from the bucket, which fails if InfluxDB is down, the token is wrong or the bucket is missing. */
async function preflightInflux(): Promise<void> {
  try {
    await queryRows(flux`from(bucket: ${bucket}) |> range(start: -1m) |> limit(n: 1)`);
  } catch (err) {
    throw new Error(`InfluxDB v2 not reachable or unauthorized: ${(err as Error).message}`);
  }
}
