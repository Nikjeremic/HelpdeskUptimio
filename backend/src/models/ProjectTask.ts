import mongoose, { Schema, Document } from 'mongoose';

export interface IProjectFileMeta {
  originalName: string;
  storedFilename: string;
  mimeType: string;
  size: number;
  uploadedBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

export interface IProjectComment {
  _id: mongoose.Types.ObjectId;
  text: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt?: Date | null;
  versions: Array<{
    text: string;
    editedAt: Date;
    editedBy?: mongoose.Types.ObjectId;
  }>;
  attachments: IProjectFileMeta[];
}

export interface IProjectTask extends Document {
  title: string;
  description?: string;
  status: string;
  priority: 'low' | 'medium' | 'high';
  project: mongoose.Types.ObjectId;
  assignedTo?: mongoose.Types.ObjectId | null;
  participants: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  lastUpdatedBy?: mongoose.Types.ObjectId | null;
  dueDate?: Date | null;
  order: number;
  completionPercent: number;
  dependsOn: mongoose.Types.ObjectId[];
  comments: mongoose.Types.DocumentArray<IProjectComment>;
  attachments: mongoose.Types.DocumentArray<IProjectFileMeta>;
  createdAt: Date;
  updatedAt: Date;
}

const FileMetaSchema = new Schema(
  {
    originalName: { type: String, required: true, trim: true },
    storedFilename: { type: String, required: true, trim: true },
    mimeType: { type: String, default: '' },
    size: { type: Number, default: 0 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const ProjectTaskSchema: Schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    status: { type: String, default: 'todo', index: true },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastUpdatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    dueDate: { type: Date, default: null },
    order: { type: Number, default: 0 },
    completionPercent: { type: Number, min: 0, max: 100, default: 0 },
    dependsOn: [{ type: Schema.Types.ObjectId, ref: 'ProjectTask' }],
    comments: [
      {
        text: { type: String, required: true, trim: true },
        createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        createdAt: { type: Date, default: Date.now },
        updatedAt: { type: Date, default: null },
        versions: [
          {
            text: { type: String, required: true },
            editedAt: { type: Date, default: Date.now },
            editedBy: { type: Schema.Types.ObjectId, ref: 'User' }
          }
        ],
        attachments: [FileMetaSchema]
      }
    ],
    attachments: [FileMetaSchema]
  },
  { timestamps: true }
);

ProjectTaskSchema.index({ project: 1, order: 1, createdAt: -1 });

export default mongoose.model<IProjectTask>('ProjectTask', ProjectTaskSchema);
