import mongoose, { Schema, Document } from 'mongoose';

export enum ActivityType {
  CREATED = 'CREATED',
  STATUS_CHANGED = 'STATUS_CHANGED',
  ASSIGNED = 'ASSIGNED',
  UNASSIGNED = 'UNASSIGNED',
  ESCALATED = 'ESCALATED',
  ESCALATION_APPROVED = 'ESCALATION_APPROVED',  // Nova aktivnost za odobrenu eskalaciju
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  MESSAGE_SENT = 'MESSAGE_SENT',
  CLOSED = 'CLOSED',
  REOPENED = 'REOPENED'
}

export interface ITicketActivity extends Document {
  ticket: mongoose.Types.ObjectId;
  activityType: ActivityType;
  performedBy: mongoose.Types.ObjectId;
  details?: {
    oldStatus?: string;
    newStatus?: string;
    assignedTo?: mongoose.Types.ObjectId;
    message?: string;
    note?: string;
    wasEscalated?: boolean;  // Da znamo da li je bio eskaliran pre preuzimanja
  };
  createdAt: Date;
}

const TicketActivitySchema: Schema = new Schema(
  {
    ticket: {
      type: Schema.Types.ObjectId,
      ref: 'Ticket',
      required: true,
      index: true
    },
    activityType: {
      type: String,
      enum: Object.values(ActivityType),
      required: true
    },
    performedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    details: {
      oldStatus: { type: String },
      newStatus: { type: String },
      assignedTo: { type: Schema.Types.ObjectId, ref: 'User' },
      message: { type: String },
      note: { type: String },
      wasEscalated: { type: Boolean }
    }
  },
  {
    timestamps: true
  }
);

// Index za brže pretraživanje
TicketActivitySchema.index({ ticket: 1, createdAt: -1 });

export default mongoose.model<ITicketActivity>('TicketActivity', TicketActivitySchema);


