import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import ToolCategorySettings from '../../../database/lib/tool_category_settings/tool_category_settings_service.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const ToolCategoryGroupsSchema = z.strictObject({
  milling: z.array(z.string().trim()),
  turning: z.array(z.string().trim()),
  swiss: z.array(z.string().trim()),
  other: z.array(z.string().trim()),
});

const UpdateToolCategorySettingsRequest = z.strictObject({
  data: z.strictObject({
    _id: z.literal('tool-categories').optional(),
    groups: ToolCategoryGroupsSchema,
  }),
});

router.get('/tool-categories', async (c) => {
  const data = await ToolCategorySettings.get();
  return c.json(data);
});

router.put(
  '/tool-categories',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateToolCategorySettingsRequest,
    invalid('Invalid tool category settings provided.', 'Invalid tool category settings provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const updated = await ToolCategorySettings.update(data.data);
    return c.json(updated);
  },
);

export default router;
