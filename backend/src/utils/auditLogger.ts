import AuditLog, { AuditAction, AuditResourceType } from '../models/AuditLog';

export const getClientIp = (req: any): string => {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }

  return req?.ip || req?.connection?.remoteAddress || '';
};

export const logAudit = async (params: {
  req?: any;
  actor?: any;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId?: string;
  resourceLabel?: string;
  metadata?: Record<string, any>;
}): Promise<void> => {
  try {
    const actor = params.actor || params.req?.user;
    await AuditLog.create({
      actor: actor?._id || actor?.id,
      actorEmail: actor?.email,
      actorRole: actor?.role,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      resourceLabel: params.resourceLabel,
      ip: params.req ? getClientIp(params.req) : undefined,
      userAgent: params.req?.headers?.['user-agent'],
      metadata: params.metadata
    });
  } catch (error) {
    console.error('❌ Error writing audit log:', error);
  }
};
