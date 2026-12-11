import { model, Schema, type Types } from 'mongoose';

export interface PresencePersonDoc {
  _id: Types.ObjectId;
  name: string;
  devices: string[];
  office: string | null;
}

/** Someone the shop map looks for: their name, their phones and tags, and their own office. */
const schema = new Schema<PresencePersonDoc>({
  name: { type: String, required: true, trim: true },
  devices: { type: [String], default: [] },
  office: { type: String, default: null },
});

export default model<PresencePersonDoc>('presence_people', schema, 'presence_people');
