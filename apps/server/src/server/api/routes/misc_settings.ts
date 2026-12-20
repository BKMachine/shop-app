import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import MiscSettings from '../../../database/lib/misc_settings/misc_settings_service.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const UpdateMiscSettingsRequest = z.strictObject({
  data: z.strictObject({
    _id: z.literal('misc-settings').optional(),
    itemLabelOffset: z.strictObject({
      x: z.number(),
      y: z.number(),
    }),
  }),
});

router.get('/misc-settings', async (c) => {
  const data = await MiscSettings.get();
  return c.json(data);
});

router.put(
  '/misc-settings',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateMiscSettingsRequest,
    invalid('Invalid misc settings provided.', 'Invalid misc settings provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const updated = await MiscSettings.update(data.data);
    return c.json(updated);
  },
);

export default router;
