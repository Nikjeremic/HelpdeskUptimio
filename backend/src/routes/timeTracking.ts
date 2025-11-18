import express from 'express';
import { 
  getAgentTimeStats, 
  getTicketTotalTime,
  getAgentDetailedStats,
  getAgentTimeOnTicket,
  getMyTimeOnTicket
} from '../controllers/timeTrackingController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

router.use(protect);

// SUPER_ADMIN routes - detaljne statistike
router.get('/agents/stats', 
  authorize(UserRole.SUPER_ADMIN), 
  getAgentTimeStats
);

router.get('/agents/:agentId/detailed', 
  authorize(UserRole.SUPER_ADMIN), 
  getAgentDetailedStats
);

// Svi autentifikovani korisnici mogu da vide ukupno vreme za tiket
router.get('/tickets/:ticketId/total', getTicketTotalTime);

// AGENT vidi svoje vreme na tiketu, SUPER_ADMIN vidi bilo koga
router.get('/tickets/:ticketId/agent/:agentId', getAgentTimeOnTicket);

// AGENT vidi samo svoj actual time na tiketu
router.get('/tickets/:ticketId/my-time', 
  authorize(UserRole.AGENT), 
  getMyTimeOnTicket
);

export default router;

