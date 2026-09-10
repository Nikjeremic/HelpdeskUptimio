import mongoose, { Schema, Document } from 'mongoose';

export interface IProjectActivity extends Document {
  user: mongoose.Types.ObjectId;
  project: mongoose.Types.ObjectId;
  lastAcknowledgedAt?: Date | null;
  taskSeenAt: Map<string, Date>;
}

const ProjectActivitySchema: Schema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    lastAcknowledgedAt: { type: Date, default: null },
    taskSeenAt: { type: Map, of: Date, default: () => new Map() }
  },
  { timestamps: true }
);

ProjectActivitySchema.index({ user: 1, project: 1 }, { unique: true });

export default mongoose.model<IProjectActivity>('ProjectActivity', ProjectActivitySchema);
