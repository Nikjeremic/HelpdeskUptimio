import mongoose, { Schema, Document } from 'mongoose';
import { TicketStatus, TicketCategory } from '../types';

export interface IStatusHistory {
  status: TicketStatus;
  changedBy: mongoose.Types.ObjectId;
  changedAt: Date;
  note?: string;
}

export interface ITicket extends Document {
  ticketNumber: string;
  title: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  clientCompany: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  assignedTo?: mongoose.Types.ObjectId;
  slaRule?: mongoose.Types.ObjectId;
  dueDate?: Date;
  resolvedAt?: Date;
  closedAt?: Date;
  // Approval fields
  approvedBy?: mongoose.Types.ObjectId;
  approvedAt?: Date;
  rejectedBy?: mongoose.Types.ObjectId;
  rejectedAt?: Date;
  rejectionReason?: string;
  // Status history
  statusHistory?: IStatusHistory[];
  // Escalation tracking
  isEscalated?: boolean;
  escalatedAt?: Date;
  escalatedBy?: mongoose.Types.ObjectId;
  tags?: string[];
  attachments?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const TicketSchema: Schema = new Schema(
  {
    ticketNumber: {
      type: String,
      required: true,
      index: { unique: true }
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      required: true
    },
    category: {
      type: String,
      enum: Object.values(TicketCategory),
      default: TicketCategory.GENERAL_INQUIRY
    },
    status: {
      type: String,
      enum: Object.values(TicketStatus),
      default: TicketStatus.NEW
    },
    clientCompany: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    slaRule: {
      type: Schema.Types.ObjectId,
      ref: 'SLARule'
    },
    dueDate: {
      type: Date
    },
    resolvedAt: {
      type: Date
    },
    closedAt: {
      type: Date
    },
    // Approval fields
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    approvedAt: {
      type: Date
    },
    rejectedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    rejectedAt: {
      type: Date
    },
    rejectionReason: {
      type: String
    },
    // Status history
    statusHistory: [{
      status: {
        type: String,
        enum: Object.values(TicketStatus),
        required: true
      },
      changedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
      },
      changedAt: {
        type: Date,
        default: Date.now
      },
      note: {
        type: String
      }
    }],
    // Escalation tracking
    isEscalated: {
      type: Boolean,
      default: false
    },
    escalatedAt: {
      type: Date
    },
    escalatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    tags: [{
      type: String,
      trim: true
    }],
    attachments: [{
      type: String
    }]
  },
  {
    timestamps: true
  }
);

// Auto-generisanje ticket broja i tracking status promena
TicketSchema.pre<ITicket>('save', async function (next) {
  if (this.isNew) {
    if (!this.ticketNumber) {
      const count = await mongoose.model('Ticket').countDocuments();
      this.ticketNumber = `TKT-${String(count + 1).padStart(6, '0')}`;
    }

    if (!this.statusHistory || this.statusHistory.length === 0) {
      this.statusHistory = [{
        status: this.status,
        changedBy: this.createdBy,
        changedAt: new Date(),
        note: 'Ticket created'
      } as IStatusHistory];
    }
  } else if (this.isModified('status')) {
    // Ako se status promenio, dodaj u istoriju
    if (!this.statusHistory) {
      this.statusHistory = [];
    }
    this.statusHistory.push({
      status: this.status,
      changedBy: this.createdBy, // Ovo će biti zamenjeno sa stvarnim user-om u controller-u
      changedAt: new Date()
    } as IStatusHistory);
  }
  next();
});

// Note: unique index is already defined via the field option above
TicketSchema.index({ clientCompany: 1, status: 1 });
TicketSchema.index({ assignedTo: 1, status: 1 });
TicketSchema.index({ createdBy: 1 });

export default mongoose.model<ITicket>('Ticket', TicketSchema); 