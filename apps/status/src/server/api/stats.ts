import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import * as z from 'zod';
import { getPartsMade, InvalidDaysError } from '../../timeseries/partsMade.js';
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

/** The parts each machine made each day, for the days from `from` to `to` (YYYY-MM-DD, included). */
stats.get(
  '/parts-made',
  zValidator('query', DaysQuery, (result, c) => {
    if (!result.success) return c.json({ error: 'Give "from" and "to" as YYYY-MM-DD.' }, 400);
  }),
  async (c) => {
    const { from, to } = c.req.valid('query');
    try {
      return c.json({ parts: await getPartsMade(from, to) });
    } catch (error) {
      if (error instanceof InvalidDaysError) return c.json({ error: error.message }, 400);
      throw error;
    }
  },
);

export default stats;
