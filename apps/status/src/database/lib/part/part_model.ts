import { model, Schema, type Types } from 'mongoose';

/**
 * The parts of a part the status app reads, to put a value on the parts machines count. Parts are
 * kept by the main server; this only reads them, so it makes no indexes of its own.
 */
export interface PartRoutingDoc {
  _id?: Types.ObjectId;
  op: number;
  operation: string;
  /** Cycle time in minutes. */
  time: number;
  noCycleTime?: boolean;
  /** Parts each step of the machine's part counter stands for on this op. 1 when unset. */
  partsPerCount?: number;
}

export interface PartDoc {
  _id: Types.ObjectId;
  part: string;
  price: number;
  routing?: PartRoutingDoc[];
  subComponentIds?: { partId: Types.ObjectId; qty: number }[];
  /** Kept up to date by the main server: dollars an hour after material, sub-components included. */
  derived?: { shopRate?: number };
}

const schema = new Schema<PartDoc>(
  {
    part: String,
    price: Number,
    routing: [
      { op: Number, operation: String, time: Number, noCycleTime: Boolean, partsPerCount: Number },
    ],
    subComponentIds: [{ partId: Schema.Types.ObjectId, qty: Number }],
    derived: { shopRate: Number },
  },
  { autoIndex: false, autoCreate: false },
);

export default model<PartDoc>('parts', schema);
