import { HttpError } from '@repo/utilities/errors';
import PartService from '../../../database/lib/part/part_service.js';
import PartNoteService from '../../../database/lib/part_note/part_note_service.js';

type NoteText = Pick<PartNoteFields, 'text' | 'priority'>;

/** Who wrote a note: the device's own id and name, which the note shows. */
type NoteAuthor = { deviceId: string; displayName: string };

/** A part's note, or a 404 when there is no such note on that part. */
async function findNoteOnPart(partId: string, noteId: string) {
  const note = await PartNoteService.findById(noteId);
  if (!note || note.partId.toString() !== partId) throw new HttpError(404, 'Note not found');
  return note;
}

function listForPart(partId: string) {
  return PartNoteService.listByPart(partId);
}

/** `deviceId` is the author's database id, which the audit records. */
async function create(partId: string, data: NoteText, author: NoteAuthor, deviceId: string) {
  const part = await PartService.findById(partId);
  if (!part) throw new HttpError(404, 'Part not found');

  return PartNoteService.create(
    {
      partId,
      text: data.text,
      priority: data.priority,
      createdByDeviceId: author.deviceId,
      createdByDisplayName: author.displayName,
      updatedByDeviceId: author.deviceId,
      updatedByDisplayName: author.displayName,
    },
    deviceId,
  );
}

async function update(
  partId: string,
  noteId: string,
  data: NoteText,
  author: NoteAuthor,
  deviceId: string,
) {
  await findNoteOnPart(partId, noteId);

  const updated = await PartNoteService.update(
    noteId,
    {
      text: data.text,
      priority: data.priority,
      updatedByDeviceId: author.deviceId,
      updatedByDisplayName: author.displayName,
    },
    deviceId,
  );
  if (!updated) throw new HttpError(404, 'Note not found');
  return updated;
}

async function remove(partId: string, noteId: string, deviceId: string): Promise<void> {
  await findNoteOnPart(partId, noteId);
  await PartNoteService.remove(noteId, deviceId);
}

export default {
  listForPart,
  create,
  update,
  remove,
};
