import PresencePersonModel, { type PresencePersonDoc } from './presence_person_model.js';

type PersonFields = Omit<PresencePerson, 'id'>;

const toPerson = (doc: PresencePersonDoc): PresencePerson => ({
  id: doc._id.toString(),
  name: doc.name,
  devices: doc.devices,
  office: doc.office,
});

async function list(): Promise<PresencePerson[]> {
  const docs = await PresencePersonModel.find().sort({ name: 1 }).lean<PresencePersonDoc[]>();
  return docs.map(toPerson);
}

async function create(fields: PersonFields): Promise<PresencePerson> {
  const doc = await PresencePersonModel.create(fields);
  return toPerson(doc.toObject());
}

/** Null if there is no such person. */
async function update(id: string, fields: PersonFields): Promise<PresencePerson | null> {
  const doc = await PresencePersonModel.findByIdAndUpdate(id, fields, {
    new: true,
    runValidators: true,
  }).lean<PresencePersonDoc>();
  return doc ? toPerson(doc) : null;
}

/** False if there was no such person. */
async function remove(id: string): Promise<boolean> {
  const { deletedCount } = await PresencePersonModel.deleteOne({ _id: id });
  return deletedCount > 0;
}

export default { list, create, update, remove };
