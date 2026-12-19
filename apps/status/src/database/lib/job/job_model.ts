import { model, Schema, type Types } from 'mongoose';

/**
 * The parts of a job the status app reads, to put a value on the parts machines count. Jobs are
 * kept by the main server; this only reads them, so it makes no indexes of its own.
 */
export interface JobTaskRunDoc {
  startedAt: Date;
  endedAt?: Date | null;
}

export interface JobTaskDoc {
  /** The task's id within its job. */
  id?: string;
  machineId: string;
  op?: number | null;
  operation?: string | null;
  startedAt: Date;
  endedAt?: Date | null;
  runs?: JobTaskRunDoc[];
  /** Parts each count stands for, from the setup; unset on older tasks, which count 1. */
  partsPerCount?: number;
}

export interface JobDoc {
  _id: Types.ObjectId;
  jobNumber: number;
  part: Types.ObjectId;
  partNumber: string;
  productionTasks: JobTaskDoc[];
}

const runSchema = new Schema<JobTaskRunDoc>({ startedAt: Date, endedAt: Date }, { _id: false });

const taskSchema = new Schema<JobTaskDoc>(
  {
    id: String,
    machineId: String,
    op: Number,
    operation: String,
    startedAt: Date,
    endedAt: Date,
    runs: { type: [runSchema], default: undefined },
    partsPerCount: Number,
  },
  { _id: false },
);

const schema = new Schema<JobDoc>(
  {
    jobNumber: Number,
    part: Schema.Types.ObjectId,
    partNumber: String,
    productionTasks: [taskSchema],
  },
  { autoIndex: false, autoCreate: false },
);

export default model<JobDoc>('jobs', schema);
