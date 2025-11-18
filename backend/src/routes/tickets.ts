import express from 'express';
import {
  createTicket,
  getTickets,
  getTicket,
  updateTicket,
  deleteTicket,
  getTicketMessages,
  getTicketActivity,
  sendMessage,
  approveTicket,
  rejectTicket,
  closeTicketAsEndUser,
  requestReopenTicket,
  assignToSelf,
  escalateTicket
} from '../controllers/ticketController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

router.use(protect);

// All authenticated users can get and create tickets
router.route('/')
  .get(getTickets) // Returns only user's own tickets for END_USER, approved for AGENT
  .post(createTicket); // All users can create tickets (END_USER creates as PENDING_APPROVAL)

router.route('/:id')
  .get(getTicket) // Users can view their own tickets, client admins/agents can view all
  .put(authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), updateTicket)
  .delete(authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), deleteTicket);

// Approval/Rejection routes - CLIENT_ADMIN, AGENT i SUPER_ADMIN
router.post('/:id/approve', 
  authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), 
  approveTicket
);

router.post('/:id/reject', 
  authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), 
  rejectTicket
);

// All authenticated users can view and send messages on tickets they have access to
router.get('/:id/messages', getTicketMessages);
router.post('/:id/messages', sendMessage);

// Get ticket activity/timeline
router.get('/:id/activity', getTicketActivity);

// End User specific routes
router.post('/:id/close', 
  authorize(UserRole.END_USER), 
  closeTicketAsEndUser
);

router.post('/:id/reopen', 
  authorize(UserRole.END_USER), 
  requestReopenTicket
);

// Agent/Super Admin specific routes
router.post('/:id/assign-to-self', 
  authorize(UserRole.AGENT, UserRole.SUPER_ADMIN),  // Samo AGENT i SUPER_ADMIN mogu da preuzmu
  assignToSelf
);

router.post('/:id/escalate', 
  authorize(UserRole.AGENT),  // Samo AGENT može da eskalira
  escalateTicket
);

export default router; 