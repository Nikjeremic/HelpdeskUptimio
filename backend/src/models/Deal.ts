import mongoose, { Schema, Document } from 'mongoose';

export type DealKind = 'RECURRING' | 'ONE_TIME';
export type DealStatus = 'ACTIVE' | 'PAUSED' | 'ENDED';

export interface IDeal extends Document {
  company: mongoose.Types.ObjectId;
  name: string;
  notes: string;
  kind: DealKind;
  quantity: number;
  unitPrice: number;
  support: boolean;
  overageRate: number;
  clientSignature: string;
  autoInvoice: boolean;
  status: DealStatus;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const DealSchema: Schema = new Schema(
  {
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    notes: {
      type: String,
      trim: true,
      default: ''
    },
    kind: {
      type: String,
      enum: ['RECURRING', 'ONE_TIME'],
      default: 'RECURRING'
    },
    quantity: {
      type: Number,
      min: 0,
      default: 1
    },
    unitPrice: {
      type: Number,
      min: 0,
      default: 0
    },
    support: {
      type: Boolean,
      default: false,
      index: true
    },
    overageRate: {
      type: Number,
      min: 0,
      default: 0
    },
    clientSignature: {
      type: String,
      trim: true,
      default: ''
    },
    autoInvoice: {
      type: Boolean,
      default: true
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'PAUSED', 'ENDED'],
      default: 'ACTIVE',
      index: true
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  },
  { timestamps: true }
);

DealSchema.index({ company: 1, status: 1, name: 1 });

export default mongoose.model<IDeal>('Deal', DealSchema);
