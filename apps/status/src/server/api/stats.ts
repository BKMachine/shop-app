import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import * as z from 'zod';
import { getCycleTimes, InvalidCycleDaysError } from '../../timeseries/cycleTimes.js';
import { getPartsRan, InvalidDaysError } from '../../timeseries/partsRan.js';
import { getDepartmentPerformance, InvalidRangeError } from '../../timeseries/performance.js';

const stats = new Hono();

const RangeQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

stats.get(
  '/department-performance',
  zValidator('query', RangeQuery, (result, c) => {
    if (!result.success) return c.json({ error: 'Invalid date.' }, 400);
  }),
  async (c) => {
    try {
      const performance = await getDepartmentPerformance(c.req.valid('query'));
      return c.json({ performance });
    } catch (error) {
      if (error instanceof InvalidRangeError) return c.json({ error: error.message }, 400);
      throw error;
    }
  },
);

const DaysQuery = z.object({
  from: z.string(),
  to: z.string(),
});

/** The parts each machine ran each day, for the days from `from` to `to` (YYYY-MM-DD, included). */
stats.get(
  '/parts-ran',
  zValidator('query', DaysQuery, (result, c) => {
    if (!result.success) return c.json({ error: 'Give "from" and "to" as YYYY-MM-DD.' }, 400);
  }),
  async (c) => {
    const { from, to } = c.req.valid('query');
    try {
      return c.json({ parts: await getPartsRan(from, to) });
    } catch (error) {
      if (error instanceof InvalidDaysError) return c.json({ error: error.message }, 400);
      throw error;
    }
  },
);

const CycleDaysQuery = z.object({ days: z.coerce.number().default(14) });

/** The machine time each routing op has taken a count over the last `days` days, by op. */
stats.get(
  '/cycle-times',
  zValidator('query', CycleDaysQuery, (result, c) => {
    if (!result.success) return c.json({ error: 'Give "days" as a number.' }, 400);
  }),
  async (c) => {
    try {
      return c.json({ ops: await getCycleTimes(c.req.valid('query').days) });
    } catch (error) {
      if (error instanceof InvalidCycleDaysError) return c.json({ error: error.message }, 400);
      throw error;
    }
  },
);

export default stats;
