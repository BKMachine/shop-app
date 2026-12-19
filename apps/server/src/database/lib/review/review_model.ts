import { type HydratedDocument, model, Schema } from 'mongoose';

type ReviewDocumentFields = Omit<
  ReviewItemBase,
  '_id' | 'createdAt' | 'updatedAt' | 'seenAt' | 'resolvedAt'
> & {
  kind: ReviewKind;
  data: unknown;
  resolution?: unknown;
  createdAt: Date;
  updatedAt: Date;
  seenAt: Date;
  resolvedAt?: Date | null;
  resolvedByDeviceId?: string | null;
  /**
   * The figure it was approved or dismissed at, such as the machine time a count. It is raised
   * again only if its source later finds it well away from this.
   */
  resolvedAtValue?: number | null;
};

const schema = new Schema<ReviewDocumentFields>(
  {
    key: { type: String, required: true, unique: true },
    kind: { type: String, required: true, enum: ['cycle-time', 'device'] },
    status: {
      type: String,
      required: true,
      enum: ['open', 'applied', 'dismissed', 'resolved'],
      default: 'open',
      index: true,
    },
    source: { type: String, required: true },
    title: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    seenAt: { type: Date, required: true },
    resolvedAt: { type: Date, default: null },
    resolvedByDeviceId: { type: String, default: null },
    resolvedByDisplayName: { type: String, default: null },
    resolution: { type: Schema.Types.Mixed, default: null },
    resolvedAtValue: { type: Number, default: null },
  },
  { timestamps: true, minimize: false },
);

export default model<ReviewDocumentFields>('reviews', schema);
export type ReviewDoc = HydratedDocument<ReviewDocumentFields>;
