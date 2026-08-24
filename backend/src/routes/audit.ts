import express from 'express';
import { getAuditLogs } from '../controllers/auditController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

router.use(protect);
router.get('/', authorize(UserRole.SUPER_ADMIN), getAuditLogs);

export default router;
