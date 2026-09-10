import express from 'express';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';
import {
  createDeal,
  deleteDeal,
  getDeal,
  listDeals,
  updateDeal
} from '../controllers/dealController';

const router = express.Router();

router.use(protect);

router.get('/', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), listDeals);
router.get('/:id', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), getDeal);
router.post('/', authorize(UserRole.SUPER_ADMIN), createDeal);
router.put('/:id', authorize(UserRole.SUPER_ADMIN), updateDeal);
router.delete('/:id', authorize(UserRole.SUPER_ADMIN), deleteDeal);

export default router;
