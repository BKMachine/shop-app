import { type HydratedDocument, model, Schema } from 'mongoose';

const deviceSchema = new Schema<DeviceFields>(
  {
    deviceId: { type: String, required: true, unique: true, index: true },
    displayName: { type: String, required: true },
    deviceType: { type: String, enum: ['pc', 'android', 'unknown'], default: 'unknown' },
    isAdmin: { type: Boolean, default: false },
    isLan: { type: Boolean, default: false },
    /** Can open the reports page (production value per machine); admins always can. */
    canViewReports: { type: Boolean, default: false },
    /** Can work the review queue (approve or dismiss what the app noticed); admins always can. */
    canReview: { type: Boolean, default: false },
    /** New devices wait for an admin to approve them. */
    approved: { type: Boolean, default: false },
    /** An admin set it to view only: it can read and print, but not save. */
    readOnly: { type: Boolean, default: false },
    blocked: { type: Boolean, default: false },

    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },

    lastIp: { type: String, default: null },
    lastUserAgent: { type: String, default: null },
  },
  {
    timestamps: true,
  },
);

export default model<DeviceFields>('devices', deviceSchema);
export type DeviceDoc = HydratedDocument<DeviceFields>;
