import _axios from 'axios';
import logger from '../../logger.js';
import { storeArduinoLights, storeArduinoPart } from '../../timeseries/arduinoLights.js';
import { arduinoMachines as machines } from '../index.js';
import type { StateChanges } from '../Machine.js';
import type ArduinoMachine from './ArduinoMachine.js';
import { abandonPart, addRun, normalizePartHistory } from './parts.js';

const POLL_INTERVAL_MS = 5000;
// One dropped packet shouldn't end a running cycle, so it takes this many misses in a row.
const MISSES_BEFORE_OFFLINE = 3;
const LIGHTS = ['green', 'yellow', 'red'] as const;

const axios = _axios.create({
  timeout: 2000,
});

interface Tracker {
  misses: number;
  reachable: boolean;
  lastFailure: string | null;
  // When the current cycle or wait started, or null if that isn't known.
  greenSince: number | null;
  yellowSince: number | null;
  // What was last recorded to InfluxDB, so only changes are written.
  recorded: string | null;
  // The board's reading just before the current run started, which its green counters are
  // measured from, or null if there wasn't one.
  runBase: ArduinoResponse | null;
  lastReading: ArduinoResponse | null;
}

// The board's counters are 32-bit and wrap.
const COUNTER_WRAP = 2 ** 32;
// The board's run time can't be much longer than the polls saw it, which are 5 s apart.
const MAX_COUNTER_EXCESS_MS = 2 * POLL_INTERVAL_MS;

const UNREACHABLE = 'unreachable';

const trackers = new Map<string, Tracker>();
let interval: NodeJS.Timeout;

export function start() {
  stop();
  interval = setInterval(run, POLL_INTERVAL_MS);
  logger.info('Started Arduino polling');
}

export function stop() {
  if (interval) {
    clearInterval(interval);
    logger.info('Stopped Arduino polling');
  }
}

function run() {
  machines.forEach((machine, location) => {
    poll(machine, location).catch((error: unknown) => {
      logger.error(`Failed to process Arduino ${location}: ${errorMessage(error)}`);
    });
  });
}

async function poll(machine: ArduinoMachine, location: string) {
  let lights: ArduinoResponse;
  try {
    const { data } = await axios.get(location);
    if (!isLights(data)) throw new Error('response is missing light states');
    lights = data;
  } catch (error) {
    recordFailure(machine, location, errorMessage(error));
    return;
  }
  recordLights(machine, location, lights);
}

function recordFailure(machine: ArduinoMachine, location: string, message: string) {
  const tracker = getTracker(location);
  tracker.misses++;
  if (tracker.misses < MISSES_BEFORE_OFFLINE) return;

  if (message !== tracker.lastFailure) {
    logger.warn(`Arduino ${location} is not responding: ${message}`);
    tracker.lastFailure = message;
  }

  tracker.reachable = false;
  record(machine, tracker, null, Date.now());

  if (machine.getState().online) machine.update({ online: false });
}

function recordLights(machine: ArduinoMachine, location: string, lights: ArduinoResponse) {
  const tracker = getTracker(location);
  const state = machine.getState();
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const changes: StateChanges<ArduinoState> = {};

  tracker.misses = 0;
  record(machine, tracker, lights, now);
  if (tracker.lastFailure) {
    logger.info(`Arduino ${location} is responding again`);
    tracker.lastFailure = null;
  }

  if (tracker.reachable) {
    if (lights.green !== state.green) {
      if (lights.green) {
        tracker.greenSince = now;
        tracker.runBase = tracker.lastReading;
      } else if (tracker.greenSince !== null) {
        const runMs = runTime(tracker.runBase, lights, now - tracker.greenSince);
        changes.lastCycle = runMs;
        Object.assign(changes, finishRun(machine, state, runMs, now));
        tracker.greenSince = null;
        tracker.runBase = null;
      }
    }
    if (lights.yellow !== state.yellow) {
      if (lights.yellow) {
        tracker.yellowSince = now;
      } else if (tracker.yellowSince !== null) {
        changes.lastOperatorTime = now - tracker.yellowSince;
        tracker.yellowSince = null;
      }
    }
  } else {
    // What happened while unreachable is unknown. A green light may be a cycle that started before
    // the outage, so its time can't be trusted, and time spent offline isn't an operator wait.
    tracker.reachable = true;
    tracker.greenSince = null;
    tracker.runBase = null;
    tracker.yellowSince = lights.yellow ? now : null;
    // A part with a run lost in the outage can't be timed.
    const history = normalizePartHistory(state.partHistory);
    if (history.partRuns.length) changes.partHistory = abandonPart(history);
  }
  tracker.lastReading = lights;

  for (const light of LIGHTS) {
    if (lights[light] !== state[light]) {
      changes[light] = lights[light];
      changes.lastStateTs = timestamp;
    }
  }

  if (!state.online) {
    changes.online = true;
    changes.lastStateTs = timestamp;
  }

  if (Object.keys(changes).length) machine.update(changes);
}

/**
 * How long green was on, from the board's own counter where it can be trusted, as it isn't held to
 * the 5-second polls. Falls back to the time the polls saw.
 */
function runTime(base: ArduinoResponse | null, end: ArduinoResponse, polledMs: number): number {
  if (
    base?.greenMs === undefined ||
    end.greenMs === undefined ||
    base.uptimeMs === undefined ||
    end.uptimeMs === undefined ||
    // The board restarted during the run, so its counters started over.
    end.uptimeMs < base.uptimeMs
  ) {
    return polledMs;
  }
  const counted = (end.greenMs - base.greenMs + COUNTER_WRAP) % COUNTER_WRAP;
  return counted > 0 && counted <= polledMs + MAX_COUNTER_EXCESS_MS ? counted : polledMs;
}

/** Adds the finished run to the part grouping, and records the part it finishes, if any. */
function finishRun(
  machine: ArduinoMachine,
  state: Readonly<ArduinoState>,
  runMs: number,
  now: number,
): StateChanges<ArduinoState> {
  const { history, part } = addRun(normalizePartHistory(state.partHistory), runMs, now);
  if (!part) return { partHistory: history };
  const derivedCycle: DerivedCycle = { ...part, endedAt: new Date(now).toISOString() };
  storeArduinoPart({ id: machine.id, name: machine.doc.name }, derivedCycle);
  machine.addDerivedPart(part.production, part.ms);
  return { partHistory: history, derivedCycle };
}

/**
 * Records the lights to InfluxDB when they change, or when green has come on again between polls,
 * which only the board's start counter shows. A lost board is recorded once.
 */
function record(
  machine: ArduinoMachine,
  tracker: Tracker,
  lights: ArduinoResponse | null,
  now: number,
) {
  const key = lights
    ? `${lights.green}|${lights.yellow}|${lights.red}|${lights.greenStarts ?? ''}`
    : UNREACHABLE;
  if (key === tracker.recorded) return;
  tracker.recorded = key;
  storeArduinoLights({ id: machine.id, name: machine.doc.name }, lights, new Date(now));
}

function getTracker(location: string): Tracker {
  let tracker = trackers.get(location);
  if (!tracker) {
    tracker = {
      misses: 0,
      reachable: false,
      lastFailure: null,
      greenSince: null,
      yellowSince: null,
      recorded: null,
      runBase: null,
      lastReading: null,
    };
    trackers.set(location, tracker);
  }
  return tracker;
}

function isLights(data: unknown): data is ArduinoResponse {
  return LIGHTS.every(
    (light) => typeof (data as Partial<ArduinoResponse> | null)?.[light] === 'boolean',
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
