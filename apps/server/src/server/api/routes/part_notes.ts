import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import type { $ZodError } from 'zod/v4/core';
import { isValidId } from '../../../database/index.js';
import PartService from '../../../database/lib/part/part_service.js';
import PartNoteService from '../../../database/lib/part_note/part_note_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const PartAndNoteIds = z.object({ partId: mongoObjectId, noteId: mongoObjectId });
const invalidNote = invalid('Invalid note data.', 'Invalid part note data provided:');

/** The part id is checked before the note id, as the message says which one is wrong. */
function firstInvalidId(error: $ZodError): string {
  return error.issues[0]?.path[0] === 'partId' ? 'Invalid part id' : 'Invalid note id';
}

// Handlers here catch failures and answer them with a 500 of their own; the HttpErrors they throw
// on purpose (a 404 for a missing part, say) are let through first so they keep their status.

const PartNoteRequest = z.strictObject({
  text: z.string().trim().min(1),
  priority: z.enum(['critical', 'default']),
});

router.get('/parts/:partId/notes', async (c) => {
  const { partId } = c.req.param();
  if (!isValidId(partId)) throw new HttpError(400, 'Invalid part id');

  try {
    const notes = await PartNoteService.listByPart(partId);
    return c.json(notes);
  } catch (err) {
    throw new HttpError(500, 'Failed to load notes', { cause: err });
  }
});

router.post(
  '/parts/:partId/notes',
  requireKnownDevice,
  zValidator('param', z.object({ partId: mongoObjectId }), invalid('Invalid part id')),
  zValidator('json', PartNoteRequest, invalidNote),
  async (c) => {
    const { partId } = c.req.valid('param');
    const data = c.req.valid('json');

    try {
      const part = await PartService.findById(partId);
      if (!part) throw new HttpError(404, 'Part not found');

      const note: PartNoteFields = {
        partId,
        text: data.text,
        priority: data.priority,
        createdByDeviceId: c.get('device').deviceId,
        createdByDisplayName: c.get('device').displayName,
        updatedByDeviceId: c.get('device').deviceId,
        updatedByDisplayName: c.get('device').displayName,
      };
      const partDoc = await PartNoteService.create(note, c.get('deviceId'));

      return c.json(partDoc);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(500, 'Failed to create note', { cause: err });
    }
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

    try {
      const note = await PartNoteService.findById(noteId);
      if (!note || note.partId.toString() !== partId) throw new HttpError(404, 'Note not found');

      const updated = await PartNoteService.update(
        noteId,
        {
          text: data.text,
          priority: data.priority,
          updatedByDeviceId: c.get('device').deviceId,
          updatedByDisplayName: c.get('device').displayName,
        },
        c.get('deviceId'),
      );
      if (!updated) throw new HttpError(404, 'Note not found');

      return c.json(updated);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(500, 'Failed to update note', { cause: err });
    }
  },
);

router.delete('/parts/:partId/notes/:noteId', requireKnownDevice, async (c) => {
  const { partId, noteId } = c.req.param();
  if (!isValidId(partId)) throw new HttpError(400, 'Invalid part id');
  if (!isValidId(noteId)) throw new HttpError(400, 'Invalid note id');

  try {
    const note = await PartNoteService.findById(noteId);
    if (!note || note.partId.toString() !== partId) throw new HttpError(404, 'Note not found');

    await PartNoteService.remove(noteId, c.get('deviceId'));
    return sendStatus(c, 204);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(500, 'Failed to delete note', { cause: err });
  }
});

export default router;
