import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import PresencePersonService from '../../../database/lib/presence_person/presence_person_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

/** The people the shop map looks for, each with their phones/tags and their own office. */
export const PersonRequest = z.strictObject({
  name: z.string().trim().min(1).max(40),
  /** ESPresense device ids, e.g. phone:dave. */
  devices: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w:.-]{1,100}$/),
    )
    .max(5)
    .transform((ids) => [...new Set(ids)]),
  /** The ESPresense room id of their office, e.g. dave_s_office. */
  office: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,64}$/)
    .nullable(),
});

// Names and whose phone is whose, so admins only, like the page that shows them.
router.get('/presence/people', requireKnownDevice, requireAdmin, async (c) => {
  return c.json(await PresencePersonService.list());
});

router.post(
  '/presence/people',
  requireKnownDevice,
  requireAdmin,
  zValidator('json', PersonRequest, invalid('Invalid person.')),
  async (c) => {
    return c.json(await PresencePersonService.create(c.req.valid('json')), 201);
  },
);

router.put(
  '/presence/people/:id',
  requireKnownDevice,
  requireAdmin,
  zValidator('param', z.object({ id: mongoObjectId }), invalid('Invalid person id.')),
  zValidator('json', PersonRequest, invalid('Invalid person.')),
  async (c) => {
    const person = await PresencePersonService.update(c.req.valid('param').id, c.req.valid('json'));
    if (!person) throw new HttpError(404, 'No such person.');
    return c.json(person);
  },
);

router.delete('/presence/people/:id', requireKnownDevice, requireAdmin, async (c) => {
  const id = mongoObjectId.safeParse(c.req.param('id'));
  if (!id.success) throw new HttpError(400, 'Invalid person id.');
  const removed = await PresencePersonService.remove(id.data);
  return sendStatus(c, removed ? 204 : 404);
});

export default router;
