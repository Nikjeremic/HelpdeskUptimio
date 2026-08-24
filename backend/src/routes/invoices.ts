import express from 'express';
import {
  getInvoices,
  getInvoice,
  getIssuerProfile,
  createInvoice,
  previewHoursInvoice,
  createInvoiceFromHours,
  markInvoicePaid,
  updateInvoiceReminder,
  sendInvoiceReminder,
  deleteInvoice
} from '../controllers/invoiceController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

router.get('/public/:id', getInvoice);

router.use(protect);

router.get('/issuer', authorize(UserRole.SUPER_ADMIN), getIssuerProfile);
router.get('/hours-preview', authorize(UserRole.SUPER_ADMIN), previewHoursInvoice);
router.post('/from-hours', authorize(UserRole.SUPER_ADMIN), createInvoiceFromHours);

router.get('/', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), getInvoices);
router.post('/', authorize(UserRole.SUPER_ADMIN), createInvoice);
router.get('/:id', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), getInvoice);
router.patch('/:id/pay', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), markInvoicePaid);
router.patch('/:id/reminder', authorize(UserRole.SUPER_ADMIN), updateInvoiceReminder);
router.post('/:id/send-reminder', authorize(UserRole.SUPER_ADMIN), sendInvoiceReminder);
router.delete('/:id', authorize(UserRole.SUPER_ADMIN), deleteInvoice);

export default router;
