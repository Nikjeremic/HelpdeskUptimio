import mongoose, { Schema, Document } from 'mongoose';

export interface IProjectColumn {
  id: string;
  title: string;
  color: string;
  order: number;
}

export interface IProjectDateChange {
  field: 'startDate' | 'endDate';
  oldValue: Date;
  newValue: Date;
  reason: string;
  changedBy: mongoose.Types.ObjectId;
  changedAt: Date;
}

export interface IProject extends Document {
  name: string;
  description?: string;
  company: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  members: mongoose.Types.ObjectId[];
  columns: IProjectColumn[];
  startDate?: Date | null;
  endDate?: Date | null;
  dateChangeHistory: IProjectDateChange[];
  status: 'active' | 'archived';
  finishedColumnId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSchema: Schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    company: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    columns: [
      {
        id: { type: String, required: true },
        title: { type: String, required: true, trim: true },
        color: { type: String, default: '#9CA3AF' },
        order: { type: Number, default: 0 }
      }
    ],
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    dateChangeHistory: [
      {
        field: { type: String, enum: ['startDate', 'endDate'], required: true },
        oldValue: { type: Date, required: true },
        newValue: { type: Date, required: true },
        reason: { type: String, required: true, trim: true },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        changedAt: { type: Date, default: Date.now }
      }
    ],
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
    finishedColumnId: { type: String, default: null }
  },
  { timestamps: true }
);

ProjectSchema.pre('save', function (next) {
  const columns = (this as any).columns;
  if (this.isNew && (!columns || columns.length === 0)) {
    (this as any).columns = [
      { id: 'todo', title: 'To Do', color: '#9CA3AF', order: 0 },
      { id: 'in-progress', title: 'In Progress', color: '#D97706', order: 1 },
      { id: 'done', title: 'Done', color: '#10B981', order: 2 }
    ];
  }
  next();
});

ProjectSchema.index({ company: 1, status: 1, updatedAt: -1 });

export default mongoose.model<IProject>('Project', ProjectSchema);
