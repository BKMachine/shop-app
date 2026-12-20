import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import type { $ZodError } from 'zod/v4/core';
import { isValidId } from '../../../database/index.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';
import PartNotes from '../services/part_notes_service.js';

const router = createRouter();

const PartAndNoteIds = z.object({ partId: mongoObjectId, noteId: mongoObjectId });
const invalidNote = invalid('Invalid note data.', 'Invalid part note data provided:');

/** The part id is checked before the note id, as the message says which one is wrong. */
function firstInvalidId(error: $ZodError): string {
  return error.issues[0]?.path[0] === 'partId' ? 'Invalid part id' : 'Invalid note id';
}

const PartNoteRequest = z.strictObject({
  text: z.string().trim().min(1),
  priority: z.enum(['critical', 'default']),
});

router.get('/parts/:partId/notes', async (c) => {
  const { partId } = c.req.param();
  if (!isValidId(partId)) throw new HttpError(400, 'Invalid part id');

  return c.json(await PartNotes.listForPart(partId));
});

router.post(
  '/parts/:partId/notes',
  requireKnownDevice,
  zValidator('param', z.object({ partId: mongoObjectId }), invalid('Invalid part id')),
  zValidator('json', PartNoteRequest, invalidNote),
  async (c) => {
    const { partId } = c.req.valid('param');
    const data = c.req.valid('json');

    const note = await PartNotes.create(partId, data, c.get('device'), c.get('deviceId'));
    return c.json(note);
  },
);

router.put(
  '/parts/:partId/notes/:noteId',
  requireKnownDevice,
  zValidator('param', PartAndNoteIds, invalid(firstInvalidId)),
  zValidator('json', PartNoteRequest, invalidNote),
  async (c) => {
    const { partId, noteId } = c.req.valid('param');
    const data = c.req.valid('json');

    const note = await PartNotes.update(partId, noteId, data, c.get('device'), c.get('deviceId'));
    return c.json(note);
  },
);

router.delete('/parts/:partId/notes/:noteId', requireKnownDevice, async (c) => {
  const { partId, noteId } = c.req.param();
  if (!isValidId(partId)) throw new HttpError(400, 'Invalid part id');
  if (!isValidId(noteId)) throw new HttpError(400, 'Invalid note id');

  await PartNotes.remove(partId, noteId, c.get('deviceId'));
  return sendStatus(c, 204);
});

export default router;
