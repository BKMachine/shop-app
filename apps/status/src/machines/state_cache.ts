import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { machineStateCacheFile } from '../directories.js';
import logger from '../logger.js';
import { markUnread } from './daily_parts.js';

const MACHINE_STATE_CACHE_MAX_AGE_MS = 5 * 60 * 1000;

interface MachineStateSnapshot {
  savedAt: string;
  machines: Record<string, MachineState>;
}

function isRecentSnapshot(savedAt: string): boolean {
  const savedAtMs = Date.parse(savedAt);

  if (Number.isNaN(savedAtMs)) {
    return false;
  }

  return Date.now() - savedAtMs < MACHINE_STATE_CACHE_MAX_AGE_MS;
}

/**
 * What still holds from a state that is too old to show: the day's part count, which the machine's
 * counter catches up from, and what has been learned about an Arduino machine's job.
 */
function lastingState(state: MachineState, savedAt: string): MachineState {
  const { partsToday } = state;
  const lasting: Partial<ArduinoState> = {};
  if (partsToday) lasting.partsToday = markUnread(partsToday, Date.parse(savedAt));
  if ('partHistory' in state) lasting.partHistory = state.partHistory;
  return lasting as MachineState;
}

/**
 * The state each machine was last saved with. After more than a few minutes only what outlasts an
 * outage is kept, and the rest starts afresh.
 */
export async function loadMachineStateSnapshot(): Promise<Map<string, MachineState>> {
  try {
    const rawSnapshot = await readFile(machineStateCacheFile, 'utf8');
    const snapshot = JSON.parse(rawSnapshot) as Partial<MachineStateSnapshot>;

    const { savedAt, machines } = snapshot;
    if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) return new Map();
    if (!machines || typeof machines !== 'object') return new Map();

    if (!isRecentSnapshot(savedAt)) {
      logger.info(`Kept only the part counts from the machine states saved at ${savedAt}.`);
      return new Map(
        Object.entries(machines).map(([id, state]) => [id, lastingState(state, savedAt)]),
      );
    }

    logger.info(`Loaded recent machine state snapshot from '${machineStateCacheFile}'.`);
    return new Map(Object.entries(machines));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn('Failed to load machine state snapshot.', error);
    }

    return new Map();
  }
}

export async function saveMachineStateSnapshot(
  machineStates: ReadonlyArray<readonly [string, MachineState]>,
): Promise<void> {
  // Written aside and moved into place, so stopping part-way can't leave half a file.
  const partialFile = `${machineStateCacheFile}.partial`;
  if (machineStates.length === 0) {
    logger.warn('Skipping machine state snapshot save because no machine states were loaded.');
    return;
  }

  const snapshot: MachineStateSnapshot = {
    savedAt: new Date().toISOString(),
    machines: Object.fromEntries(machineStates),
  };

  try {
    await mkdir(path.dirname(machineStateCacheFile), { recursive: true });
    await writeFile(partialFile, JSON.stringify(snapshot), 'utf8');
    await rename(partialFile, machineStateCacheFile);
    logger.debug(
      `Saved machine state snapshot for ${machineStates.length} machines to '${machineStateCacheFile}'.`,
    );
  } catch (error) {
    logger.warn('Failed to save machine state snapshot.', error);
  }
}
