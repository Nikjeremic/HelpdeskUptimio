import mongoose, { Schema, Document } from 'mongoose';
import { SLAPriority } from '../types';

export interface ISLARule extends Document {
  name: string;
  description?: string;
  priority: SLAPriority;
  responseTimeMinutes: number;
  resolutionTimeMinutes: number;
  company?: mongoose.Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SLARuleSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      trim: true
    },
    priority: {
      type: String,
      enum: Object.values(SLAPriority),
      required: true
    },
    responseTimeMinutes: {
      type: Number,
      required: true,
      min: 0
    },
    resolutionTimeMinutes: {
      type: Number,
      required: true,
      min: 0
    },
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company'
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

SLARuleSchema.index({ company: 1, priority: 1 });

export default mongoose.model<ISLARule>('SLARule', SLARuleSchema); 