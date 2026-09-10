import mongoose, { Schema, Document } from 'mongoose';

export interface INotification extends Document {
  recipient: mongoose.Types.ObjectId;
  recipientRole: string;
  company: mongoose.Types.ObjectId;
  type: 'TICKET_CREATED' | 'TICKET_APPROVED' | 'TICKET_REJECTED' | 'TICKET_ASSIGNED' | 
        'TICKET_UPDATED' | 'TICKET_RESOLVED' | 'USER_CREATED' | 'USER_UPDATED' | 
        'MESSAGE_RECEIVED' | 'APPROVAL_NEEDED' | 'PROJECT_MENTION' | 'PROJECT_TASK_UPDATED' |
        'DEAL_CREATED' | 'DEAL_UPDATED' | 'DEAL_DELETED' |
        'INVOICE_CREATED' | 'INVOICE_PAID';
  title: string;
  message: string;
  relatedTicket?: mongoose.Types.ObjectId;
  relatedUser?: mongoose.Types.ObjectId;
  relatedProject?: mongoose.Types.ObjectId;
  relatedTask?: mongoose.Types.ObjectId;
  relatedDeal?: mongoose.Types.ObjectId;
  relatedInvoice?: mongoose.Types.ObjectId;
  isRead: boolean;
  createdAt: Date;
}

const NotificationSchema: Schema = new Schema(
  {
    recipient: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    recipientRole: {
      type: String,
      required: true,
      index: true
    },
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true
    },
    type: {
      type: String,
      enum: [
        'TICKET_CREATED',
        'TICKET_APPROVED',
        'TICKET_REJECTED',
        'TICKET_ASSIGNED',
        'TICKET_UPDATED',
        'TICKET_RESOLVED',
        'USER_CREATED',
        'USER_UPDATED',
        'MESSAGE_RECEIVED',
        'APPROVAL_NEEDED',
        'PROJECT_MENTION',
        'PROJECT_TASK_UPDATED',
        'DEAL_CREATED',
        'DEAL_UPDATED',
        'DEAL_DELETED',
        'INVOICE_CREATED',
        'INVOICE_PAID'
      ],
      required: true
    },
    title: {
      type: String,
      required: true
    },
    message: {
      type: String,
      required: true
    },
    relatedTicket: {
      type: Schema.Types.ObjectId,
      ref: 'Ticket'
    },
    relatedUser: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    relatedProject: {
      type: Schema.Types.ObjectId,
      ref: 'Project'
    },
    relatedTask: {
      type: Schema.Types.ObjectId,
      ref: 'ProjectTask'
    },
    relatedDeal: {
      type: Schema.Types.ObjectId,
      ref: 'Deal'
    },
    relatedInvoice: {
      type: Schema.Types.ObjectId,
      ref: 'Invoice'
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true
    }
  },
  {
    timestamps: true
  }
);

// Composite indexes for efficient queries
NotificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ company: 1, createdAt: -1 });

export default mongoose.model<INotification>('Notification', NotificationSchema);




