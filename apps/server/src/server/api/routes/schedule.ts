import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import { isDayKey, MAX_SCHEDULE_DAYS } from '@repo/utilities/schedule';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import ScheduleService, {
  ScheduleNotFoundError,
} from '../../../database/lib/schedule/schedule_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

/** The most entries one move can shift; a full row on the busiest machine is well under this. */
const MAX_PLACEMENTS = 500;

const dayKey = z.string().trim().refine(isDayKey, { message: 'Expected a YYYY-MM-DD date.' });

const placementFields = {
  machineId: mongoObjectId,
  start: dayKey,
  days: z.number().int().min(1).max(MAX_SCHEDULE_DAYS),
};

const PlacementSchema = z.strictObject({ _id: mongoObjectId, ...placementFields });

export const CreateScheduleEntryRequest = z.strictObject({
  entry: z.strictObject({
    job: mongoObjectId,
    routingId: mongoObjectId.nullish(),
    op: z.number().int().positive().nullish(),
    operation: z.string().trim().max(200).nullish(),
    department: z.union([mongoObjectId, z.literal('other')]).nullish(),
    ...placementFields,
  }),
  /** Entries the new booking pushed later on its machine. */
  pushed: z.array(PlacementSchema).max(MAX_PLACEMENTS).optional(),
});

export const PlaceScheduleEntriesRequest = z.strictObject({
  entries: z.array(PlacementSchema).min(1).max(MAX_PLACEMENTS),
});

const percent = z.number().min(1).max(100);

export const UpdateScheduleSettingsRequest = z.strictObject({
  settings: z
    .strictObject({
      workdayStartHour: z.number().int().min(0).max(23),
      workdayEndHour: z.number().int().min(1).max(24),
      workdays: z.array(z.number().int().min(0).max(6)).max(7),
      defaultUtilization: percent,
      departmentUtilization: z.record(mongoObjectId, percent),
    })
    .refine((settings) => settings.workdayEndHour > settings.workdayStartHour, {
      path: ['workdayEndHour'],
      message: 'The working day must end after it starts.',
    })
    .refine((settings) => new Set(settings.workdays).size === settings.workdays.length, {
      path: ['workdays'],
      message: 'Each working day can only be listed once.',
    }),
});

const ListScheduleQuery = z.strictObject({
  from: dayKey,
  to: dayKey.optional(),
});

const ListEndedScheduleQuery = z.strictObject({ before: dayKey });
const invalidRange = invalid('Invalid schedule range.');

router.get('/schedule', zValidator('query', ListScheduleQuery, invalidRange), async (c) => {
  const data = c.req.valid('query');

  const entries = await ScheduleService.list(data);
  return c.json(entries);
});

router.get(
  '/schedule/ended',
  zValidator('query', ListEndedScheduleQuery, invalidRange),
  async (c) => {
    const data = c.req.valid('query');

    const ended = await ScheduleService.listEnded(data.before);
    return c.json(ended);
  },
);

router.get('/schedule/settings', async (c) => {
  const settings = await ScheduleService.getSettings();
  return c.json(settings);
});

router.put(
  '/schedule/settings',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateScheduleSettingsRequest,
    invalid('Invalid schedule settings.', 'Invalid schedule settings provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const settings = await ScheduleService.updateSettings(data.settings, c.get('deviceId'));
    return c.json(settings);
  },
);

router.post(
  '/schedule',
  requireKnownDevice,
  zValidator(
    'json',
    CreateScheduleEntryRequest,
    invalid('Invalid schedule entry.', 'Invalid schedule entry provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const entry = await ScheduleService.create(data.entry, data.pushed ?? [], c.get('deviceId'));
      return c.json(entry, 201);
    } catch (e) {
      if (e instanceof ScheduleNotFoundError) throw new HttpError(404, e.message);
      throw e;
    }
  },
);

router.put(
  '/schedule',
  requireKnownDevice,
  zValidator(
    'json',
    PlaceScheduleEntriesRequest,
    invalid('Invalid schedule placements.', 'Invalid schedule placements provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    try {
      await ScheduleService.place(data.entries, c.get('deviceId'));
      return sendStatus(c, 204);
    } catch (e) {
      if (e instanceof ScheduleNotFoundError) throw new HttpError(404, e.message);
      throw e;
    }
  },
);

router.delete('/schedule/:id', requireKnownDevice, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid schedule entry id.');

  const removed = await ScheduleService.remove(id, c.get('deviceId'));
  if (!removed) throw new HttpError(404, 'Schedule entry not found.');
  return sendStatus(c, 204);
});

export default router;
