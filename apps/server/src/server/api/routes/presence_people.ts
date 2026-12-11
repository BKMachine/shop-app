import { Router } from 'express';
import * as z from 'zod';
import PresencePersonService from '../../../database/lib/presence_person/presence_person_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireAdmin,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

/** The people the shop map looks for, each with their phones/tags and their own office. */
export const PersonRequest = z.strictObject({
  name: z.string().trim().min(1).max(40),
  /** ESPresense device ids, e.g. phone:dave. */
  devices: z
    .array(z.string().regex(/^[\w:.-]{1,100}$/))
    .max(5)
    .transform((ids) => [...new Set(ids)]),
  /** The ESPresense room id of their office, e.g. dave_s_office. */
  office: z
    .string()
    .regex(/^[\w.-]{1,64}$/)
    .nullable(),
});

// Names and whose phone is whose, so admins only, like the page that shows them.
router.get('/presence/people', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  try {
    res.status(200).json(await PresencePersonService.list());
  } catch (e) {
    next(e);
  }
});

router.post('/presence/people', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  const body = PersonRequest.safeParse(req.body);
  if (!body.success) return next(new HttpError(400, 'Invalid person.'));
  try {
    res.status(201).json(await PresencePersonService.create(body.data));
  } catch (e) {
    next(e);
  }
});

router.put('/presence/people/:id', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  const id = mongoObjectId.safeParse(req.params.id);
  const body = PersonRequest.safeParse(req.body);
  if (!id.success) return next(new HttpError(400, 'Invalid person id.'));
  if (!body.success) return next(new HttpError(400, 'Invalid person.'));
  try {
    const person = await PresencePersonService.update(id.data, body.data);
    if (!person) return next(new HttpError(404, 'No such person.'));
    res.status(200).json(person);
  } catch (e) {
    next(e);
  }
});

router.delete('/presence/people/:id', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  const id = mongoObjectId.safeParse(req.params.id);
  if (!id.success) return next(new HttpError(400, 'Invalid person id.'));
  try {
    const removed = await PresencePersonService.remove(id.data);
    res.sendStatus(removed ? 204 : 404);
  } catch (e) {
    next(e);
  }
});

export default router;
