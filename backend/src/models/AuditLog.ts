import mongoose, { Schema, Document } from 'mongoose';

export type AuditAction =
  | 'PASSWORD_RESET'
  | 'RESEND_VERIFICATION'
  | 'TWO_FACTOR_ENABLED'
  | 'TWO_FACTOR_DISABLED'
  | 'TWO_FACTOR_RECOVERY_REGENERATED'
  | 'USER_DELETED'
  | 'COMPANY_DELETED'
  | 'TICKETS_EXPORTED'
  | 'TICKETS_IMPORTED'
  | 'ACCOUNT_LOCKED'
  | 'PROJECTS_TRIAL_STARTED'
  | 'PROJECTS_EXPORTED'
  | 'PROJECTS_IMPORTED'
  | 'PROJECTS_DELETED';

export type AuditResourceType = 'USER' | 'COMPANY' | 'AUTH';

export interface IAuditLog extends Document {
  actor?: mongoose.Types.ObjectId;
  actorEmail?: string;
  actorRole?: string;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId?: string;
  resourceLabel?: string;
  ip?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
  createdAt: Date;
}

const AuditLogSchema: Schema = new Schema(
  {
    actor: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    actorEmail: {
      type: String,
      trim: true
    },
    actorRole: {
      type: String,
      trim: true
    },
    action: {
      type: String,
      required: true,
      index: true
    },
    resourceType: {
      type: String,
      required: true,
      enum: ['USER', 'COMPANY', 'AUTH']
    },
    resourceId: {
      type: String,
      index: true
    },
    resourceLabel: {
      type: String,
      trim: true
    },
    ip: {
      type: String
    },
    userAgent: {
      type: String
    },
    metadata: {
      type: Schema.Types.Mixed
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }
  }
);

AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });

export default mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
