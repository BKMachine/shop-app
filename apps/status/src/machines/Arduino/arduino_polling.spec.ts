import type { MachineDoc } from '../../database/lib/machine/machine_model.js';

jest.mock('axios', () => {
  const get = jest.fn();
  return { __esModule: true, default: { create: () => ({ get }), __get: get } };
});
jest.mock('../../logger.js', () => ({
  __esModule: true,
  default: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../index.js', () => ({ arduinoMachines: new Map() }));
jest.mock('../../timeseries/arduinoLights.js', () => ({
  storeArduinoLights: jest.fn(),
  storeArduinoPart: jest.fn(),
}));

const POLL = 5000;
const MINUTE = 60000;
const HOUR = 60 * MINUTE;

interface Lights {
  green?: boolean;
  yellow?: boolean;
  red?: boolean;
  greenStarts?: number;
  greenMs?: number;
  uptimeMs?: number;
}

async function setup() {
  jest.resetModules();
  const { default: axios } = (await import('axios')) as unknown as {
    default: { __get: jest.Mock };
  };
  const { default: logger } = await import('../../logger.js');
  const { arduinoMachines } = await import('../index.js');
  const { default: ArduinoMachine } = await import('./ArduinoMachine.js');
  const { storeArduinoLights, storeArduinoPart } = (await import(
    '../../timeseries/arduinoLights.js'
  )) as unknown as { storeArduinoLights: jest.Mock; storeArduinoPart: jest.Mock };
  const polling = await import('./arduino_polling.js');

  const doc = { _id: 'id-1', location: 'http://me1', brand: 'x' } as unknown as MachineDoc;
  const machine = new ArduinoMachine(doc);
  arduinoMachines.set('http://me1', machine);

  const get = axios.__get;
  get.mockReset();
  const state = () => machine.getState();

  /** Every poll during this time sees these lights. */
  async function hold(lights: Lights, ms: number = POLL) {
    get.mockResolvedValue({ data: { green: false, yellow: false, red: false, ...lights } });
    await jest.advanceTimersByTimeAsync(ms);
  }

  /** Every poll during this time gets no response. */
  async function noResponse(ms: number = POLL, message = 'timeout of 2000ms exceeded') {
    get.mockRejectedValue(new Error(message));
    await jest.advanceTimersByTimeAsync(ms);
  }

  polling.start();
  return {
    get,
    hold,
    logger,
    machine,
    noResponse,
    polling,
    state,
    storeArduinoLights,
    storeArduinoPart,
  };
}

describe('Arduino polling', () => {
  let stop: () => void;

  beforeEach(() => jest.useFakeTimers());

  afterEach(() => {
    stop?.();
    jest.useRealTimers();
  });

  /** Polling, with the board having answered once with no lights on. */
  async function start() {
    const context = await setup();
    stop = context.polling.stop;
    await context.hold({});
    return context;
  }

  describe('status', () => {
    it('shows the light that is on', async () => {
      const { hold, machine } = await start();
      await hold({ green: true });
      expect(machine.getStatus()).toBe('green');
      await hold({ yellow: true });
      expect(machine.getStatus()).toBe('yellow');
      await hold({ red: true });
      expect(machine.getStatus()).toBe('red');
      await hold({});
      expect(machine.getStatus()).toBe('idle');
    });
  });

  describe('when the board does not respond', () => {
    it('stays online through two missed polls', async () => {
      const { hold, machine, noResponse } = await start();
      await hold({ green: true });

      await noResponse(POLL * 2);

      expect(machine.getStatus()).toBe('green');
    });

    it('goes offline on the third miss in a row', async () => {
      const { hold, machine, noResponse } = await start();
      await hold({ green: true });

      await noResponse(POLL * 3);

      expect(machine.getStatus()).toBe('offline');
    });

    it('needs the misses to be in a row', async () => {
      const { hold, machine, noResponse } = await start();
      await noResponse();
      await hold({});
      await noResponse();

      expect(machine.getStatus()).toBe('idle');
    });

    it('logs once however long the outage lasts, and logs the recovery', async () => {
      const { hold, logger, noResponse } = await start();

      await noResponse(HOUR);
      expect(logger.warn).toHaveBeenCalledTimes(1);

      await hold({});
      expect(logger.info).toHaveBeenCalledWith('Arduino http://me1 is responding again');
    });

    it('does not log a single missed poll', async () => {
      const { logger, noResponse } = await start();
      await noResponse();
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });

  describe('when the response is unusable', () => {
    it.each([
      ['a web page', '<html>not an arduino</html>'],
      ['a cut-off reply', '{"green":true,"yel'],
      ['a missing light', { green: true, yellow: false }],
      ['a value that is not true or false', { green: 1, yellow: 0, red: 0 }],
      ['nothing', null],
    ])('treats %s as a missed poll', async (_name, data) => {
      const { get, machine } = await start();

      get.mockResolvedValue({ data });
      await jest.advanceTimersByTimeAsync(POLL * 3);

      expect(machine.getStatus()).toBe('offline');
    });

    it('does not let the board set other state', async () => {
      const { get, state } = await start();

      get.mockResolvedValue({
        data: { green: false, yellow: false, red: false, online: false, lastOperatorTime: 99 },
      });
      await jest.advanceTimersByTimeAsync(POLL);

      expect(state().online).toBe(true);
      expect(state().lastOperatorTime).toBe(0);
    });
  });

  describe('cycle times', () => {
    it('records a normal cycle', async () => {
      const { hold, state } = await start();
      await hold({ green: true }, MINUTE);
      await hold({});
      expect(state().lastCycle).toEqual([MINUTE]);
    });

    it('keeps the full time when one poll is missed', async () => {
      const { hold, noResponse, state } = await start();
      await hold({ green: true }, MINUTE);
      await noResponse();
      await hold({ green: true }, MINUTE);
      await hold({});
      expect(state().lastCycle).toEqual([2 * MINUTE + POLL]);
    });

    it("times a cycle from the board's own counter, not the polls", async () => {
      const { hold, state } = await start();
      await hold({ greenStarts: 4, greenMs: 100000, uptimeMs: 500000 });
      await hold({ green: true, greenStarts: 5, greenMs: 100000, uptimeMs: 505000 }, MINUTE);
      await hold({ greenStarts: 5, greenMs: 158321, uptimeMs: 570000 });
      expect(state().lastCycle).toEqual([58321]);
    });

    it('falls back to the polls when the board restarted during the cycle', async () => {
      const { hold, state } = await start();
      await hold({ greenStarts: 4, greenMs: 100000, uptimeMs: 500000 });
      await hold({ green: true, greenStarts: 4, greenMs: 100000, uptimeMs: 505000 }, MINUTE);
      await hold({ greenStarts: 1, greenMs: 20000, uptimeMs: 30000 });
      expect(state().lastCycle).toEqual([MINUTE]);
    });

    it('works out parts from the cycles and keeps what it learned in the state', async () => {
      const { hold, state, storeArduinoPart } = await start();
      // 5 runs to learn the machine, then 3 main runs and 3 part times to compare with.
      for (let i = 0; i < 12; i++) {
        await hold({ green: true }, 30000);
        await hold({}, POLL);
      }
      expect(state().derivedCycle).toMatchObject({
        ms: 30000,
        production: true,
        confidence: 'high',
      });
      expect(state().partHistory?.runs.length).toBe(12);
      expect(storeArduinoPart).toHaveBeenCalledTimes(12);
      // The first 8 were still being learned, so they aren't in the day's count.
      expect(state().partsToday).toMatchObject({ count: 4, unconfirmed: 8, derived: true });
    });

    it('discards a cycle that continued through an outage', async () => {
      const { hold, noResponse, state } = await start();
      await hold({ green: true }, MINUTE);
      await noResponse(MINUTE);
      await hold({ green: true }, MINUTE);
      await hold({});
      expect(state().lastCycle).toEqual([]);
    });

    it('does not count power-off as a cycle when green was on at shutdown', async () => {
      const { hold, noResponse, state } = await start();
      await hold({ green: true }, MINUTE);
      await noResponse(14 * HOUR);
      await hold({});
      expect(state().lastCycle).toEqual([]);
    });

    it('records the next full cycle after an outage', async () => {
      const { hold, noResponse, state } = await start();
      await noResponse(HOUR);
      await hold({});
      await hold({ green: true }, MINUTE);
      await hold({});
      expect(state().lastCycle).toEqual([MINUTE]);
    });

    it('is not shortened by another light changing during the cycle', async () => {
      const { hold, state } = await start();
      await hold({ green: true }, MINUTE);
      await hold({ green: true, red: true });
      await hold({ green: true }, 10000);
      await hold({});
      expect(state().lastCycle).toEqual([MINUTE + POLL + 10000]);
    });
  });

  describe('operator time', () => {
    it('measures how long yellow was on', async () => {
      const { hold, state } = await start();
      await hold({ yellow: true }, MINUTE);
      await hold({ green: true });
      expect(state().lastOperatorTime).toBe(MINUTE);
    });

    it('does not count power-off as a wait when yellow was on at shutdown', async () => {
      const { hold, noResponse, state } = await start();
      await hold({ yellow: true }, MINUTE);
      await noResponse(14 * HOUR);
      await hold({});
      expect(state().lastOperatorTime).toBe(0);
    });

    it('measures a wait from the board returning, not from before the outage', async () => {
      const { hold, noResponse, state } = await start();
      await hold({ yellow: true }, MINUTE);
      await noResponse(14 * HOUR);
      await hold({ yellow: true }, MINUTE);
      await hold({});
      expect(state().lastOperatorTime).toBe(MINUTE);
    });
  });

  // ME1's firmware holds a flashing yellow on, so it can overlap the start of a cycle.
  describe('when a latched yellow overlaps green', () => {
    it('keeps the full wait and the full cycle', async () => {
      const { hold, state } = await start();
      await hold({ yellow: true }, MINUTE);
      await hold({ green: true, yellow: true });
      await hold({ green: true }, MINUTE - POLL);
      await hold({});

      expect(state().lastOperatorTime).toBe(MINUTE + POLL);
      expect(state().lastCycle).toEqual([MINUTE]);
    });
  });

  // Operators often turn off the panel but not the breaker, so the board keeps answering. The
  // machine registry checks every machine for this each minute.
  describe('when no lights have been on for 4 hours', () => {
    it('stays idle until 4 hours have passed', async () => {
      const { hold, machine } = await start();
      await hold({}, 4 * HOUR - 2 * POLL);
      machine.checkIdle();
      expect(machine.getStatus()).toBe('idle');
    });

    it('shows offline after 4 hours, while the board is still reachable', async () => {
      const { hold, machine, state } = await start();
      await hold({}, 4 * HOUR);
      machine.checkIdle();
      expect(machine.getStatus()).toBe('offline');
      expect(machine.toJSON().state.online).toBe(false);
      expect(state().online).toBe(true);
    });

    it('comes back when a light comes on, and records that cycle', async () => {
      const { hold, machine, state } = await start();
      await hold({}, 5 * HOUR);
      machine.checkIdle();

      await hold({ green: true }, MINUTE);
      expect(machine.getStatus()).toBe('green');
      expect(machine.toJSON().state.online).toBe(true);
      await hold({});

      expect(state().lastCycle).toEqual([MINUTE]);
    });

    it('counts 4 hours from when the last light went off', async () => {
      const { hold, machine } = await start();
      await hold({}, 3 * HOUR);
      await hold({ yellow: true });

      await hold({}, 3 * HOUR);
      machine.checkIdle();

      expect(machine.getStatus()).toBe('idle');
    });

    it('starts counting again when the machine is powered back on', async () => {
      const { hold, machine, noResponse } = await start();
      await hold({}, 3 * HOUR);
      await noResponse(14 * HOUR);

      await hold({}, 2 * HOUR);
      machine.checkIdle();

      expect(machine.getStatus()).toBe('idle');
    });

    it('is not treated as a failure', async () => {
      const { hold, logger, machine } = await start();
      await hold({}, 5 * HOUR);
      machine.checkIdle();
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });

  describe('recording to InfluxDB', () => {
    /** The readings recorded so far, or null where the board was recorded as not answering. */
    function recorded(store: jest.Mock) {
      return store.mock.calls.map(([, reading]) => reading as ArduinoResponse | null);
    }

    it('records the first reading and each change, but not repeats', async () => {
      const { hold, storeArduinoLights } = await start();
      await hold({}, 3 * POLL);
      await hold({ green: true, greenStarts: 1 }, 3 * POLL);
      await hold({ yellow: true, greenStarts: 1 }, 2 * POLL);

      expect(recorded(storeArduinoLights).map((r) => r && [r.green, r.yellow])).toEqual([
        [false, false],
        [true, false],
        [false, true],
      ]);
    });

    it('records the counters with the lights', async () => {
      const { hold, storeArduinoLights } = await start();
      await hold({ green: true, greenStarts: 7, greenMs: 1234 });

      expect(recorded(storeArduinoLights).at(-1)).toMatchObject({
        green: true,
        greenStarts: 7,
        greenMs: 1234,
      });
    });

    it('records green coming on again between polls, though the lights look the same', async () => {
      const { hold, storeArduinoLights } = await start();
      await hold({ green: true, greenStarts: 3 });
      // Green went off and on again within one poll interval.
      await hold({ green: true, greenStarts: 4 });

      expect(recorded(storeArduinoLights).map((r) => r?.greenStarts)).toEqual([undefined, 3, 4]);
    });

    it('records a board that stops answering once, and its first reading back', async () => {
      const { hold, noResponse, storeArduinoLights } = await start();
      await noResponse(10 * POLL);
      await hold({ green: true });

      expect(recorded(storeArduinoLights)).toEqual([
        expect.objectContaining({ green: false }),
        null,
        expect.objectContaining({ green: true }),
      ]);
    });

    it('does not record a missed poll that falls short of going offline', async () => {
      const { hold, noResponse, storeArduinoLights } = await start();
      await noResponse(2 * POLL);
      await hold({});

      expect(recorded(storeArduinoLights)).toHaveLength(1);
    });
  });
});
