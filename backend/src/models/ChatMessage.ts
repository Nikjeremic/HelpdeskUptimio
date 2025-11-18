import mongoose, { Schema, Document } from 'mongoose';

export interface IChatMessage extends Document {
  ticket: mongoose.Types.ObjectId;
  sender: mongoose.Types.ObjectId;
  message: string;
  messageType: 'TEXT' | 'FILE' | 'SYSTEM';
  attachments?: string[];
  isRead: boolean;
  readBy: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const ChatMessageSchema: Schema = new Schema(
  {
    ticket: {
      type: Schema.Types.ObjectId,
      ref: 'Ticket',
      required: true
    },
    sender: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    message: {
      type: String,
      required: true
    },
    messageType: {
      type: String,
      enum: ['TEXT', 'FILE', 'SYSTEM'],
      default: 'TEXT'
    },
    attachments: [{
      type: String
    }],
    isRead: {
      type: Boolean,
      default: false
    },
    readBy: [{
      type: Schema.Types.ObjectId,
      ref: 'User'
    }]
  },
  {
    timestamps: true
  }
);

ChatMessageSchema.index({ ticket: 1, createdAt: -1 });
ChatMessageSchema.index({ sender: 1 });

export default mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema); 