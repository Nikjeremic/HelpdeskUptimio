import { Response } from 'express';
import AuditLog from '../models/AuditLog';

export const getAuditLogs = async (req: any, res: Response) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10)));
    const action = String(req.query.action || '').trim();
    const search = String(req.query.search || '').trim();

    const filter: any = {};
    if (action) {
      filter.action = action;
    }

    if (search) {
      filter.$or = [
        { actorEmail: { $regex: search, $options: 'i' } },
        { resourceLabel: { $regex: search, $options: 'i' } },
        { resourceId: { $regex: search, $options: 'i' } }
      ];
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actor', 'firstName lastName email role')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      AuditLog.countDocuments(filter)
    ]);

    res.status(200).json({
      success: true,
      data: logs,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching audit logs', error: error.message });
  }
};
