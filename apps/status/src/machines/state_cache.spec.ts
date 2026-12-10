import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../logger.js', () => ({
  __esModule: true,
  default: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const MINUTE = 60000;
const state = {
  online: true,
  green: true,
  partsToday: { day: '2026-12-10', count: 12, counter: 340 },
  partHistory: { runs: [1], mains: [], parts: [], partRuns: [], lastRunEnd: null },
} as unknown as ArduinoState;

describe('saved machine states', () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'state-cache-'));
    file = path.join(dir, 'cache.json');
    jest.resetModules();
    jest.doMock('../directories.js', () => ({ machineStateCacheFile: file }));
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  const saved = (minutesAgo: number) =>
    writeFile(
      file,
      JSON.stringify({
        savedAt: new Date(Date.now() - minutesAgo * MINUTE).toISOString(),
        machines: { 'id-1': state },
      }),
    );

  it('come back whole after a quick restart', async () => {
    const cache = await import('./state_cache.js');
    await cache.saveMachineStateSnapshot([['id-1', state]]);

    expect((await cache.loadMachineStateSnapshot()).get('id-1')).toEqual(state);
    expect(await readdir(dir)).toEqual(['cache.json']);
  });

  it('keep the part count, but not the rest, after a long outage', async () => {
    const { loadMachineStateSnapshot } = await import('./state_cache.js');
    await saved(60);

    const loaded = (await loadMachineStateSnapshot()).get('id-1') as ArduinoState;
    expect(loaded.partsToday).toMatchObject({ day: '2026-12-10', count: 12, counter: 340 });
    // Parts made during the outage only count if it was all in one day.
    expect(loaded.partsToday?.unreadSince).toBeDefined();
    expect(loaded.partHistory).toEqual(state.partHistory);
    expect(loaded).not.toHaveProperty('online');
  });

  it('are empty when nothing usable was saved', async () => {
    const { loadMachineStateSnapshot } = await import('./state_cache.js');
    expect((await loadMachineStateSnapshot()).size).toBe(0);
    await writeFile(file, '{"savedAt":"nonsense","machines":{}}');
    expect((await loadMachineStateSnapshot()).size).toBe(0);
  });
});
