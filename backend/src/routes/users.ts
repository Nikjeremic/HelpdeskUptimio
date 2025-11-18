import express from 'express';
import { 
  getUsers, 
  getUser, 
  createUser, 
  updateUser, 
  deleteUser, 
  resetUserPassword,
  getUsersByCompany 
} from '../controllers/userController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

// All routes are protected
router.use(protect);

// Get all users (client admins, agents, and super admins can view)
router.get('/', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN, UserRole.AGENT), getUsers);

// Get single user (client admins, agents, and super admins can view)
router.get('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN, UserRole.AGENT), getUser);

// Create new user (client admins and super admins)
router.post('/', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), createUser);

// Update user (client admins and super admins)
router.put('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), updateUser);

// Delete user (client admins and super admins)
router.delete('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), deleteUser);

// Reset user password (client admins and super admins)
router.post('/:id/reset-password', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), resetUserPassword);

// Get users by company (client admins, agents, and super admins can view)
router.get('/company/:companyId', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN, UserRole.AGENT), getUsersByCompany);

export default router;
