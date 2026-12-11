import { model, Schema } from 'mongoose';

/** Where a presence sensor sits on the shop floor plan. See PresencePlacement. */
const schema = new Schema<PresencePlacement>({
  key: { type: String, unique: true, required: true },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
});

export default model<PresencePlacement>('presence_placements', schema, 'presence_placements');
