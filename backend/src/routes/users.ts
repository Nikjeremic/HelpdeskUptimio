import express from 'express';
import { 
  getUsers, 
  getUser, 
  createUser, 
  updateUser, 
  deleteUser, 
  resetUserPassword,
  getUsersByCompany,
  updateMyAvatar,
  removeMyAvatar,
  setMyUsername,
  updateMyNotificationSettings,
  updateMyTimezone,
  updateUserUsername,
  resendVerificationEmail
} from '../controllers/userController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

// All routes are protected
router.use(protect);

// Own profile (all authenticated users)
router.put('/me/avatar', updateMyAvatar);
router.delete('/me/avatar', removeMyAvatar);
router.put('/me/username', setMyUsername);
router.put('/me/notification-settings', updateMyNotificationSettings);
router.put('/me/timezone', updateMyTimezone);

// Get all users
router.get('/', authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), getUsers);

// Get users by company (mora biti pre /:id)
router.get('/company/:companyId', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), getUsersByCompany);

// Get single user
router.get('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), getUser);

// Username can be changed by a superior after the user sets it once
router.put('/:id/username', authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), updateUserUsername);

// Create new user (client admins and super admins)
router.post('/', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), createUser);

// Update user (client admins and super admins)
router.put('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), updateUser);

// Delete user (client admins and super admins)
router.delete('/:id', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), deleteUser);

// Reset user password (client admins and super admins)
router.post('/:id/reset-password', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), resetUserPassword);

// Resend email verification (client admins and super admins)
router.post('/:id/resend-verification', authorize(UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN), resendVerificationEmail);

export default router;
