import express from 'express';
import { register, login, getMe, refreshToken, logout } from '../controllers/authController';
import { protect } from '../middleware/auth';
import { loginLimiter, registrationLimiter } from '../middleware/rateLimiter';

const router = express.Router();

router.post('/register', registrationLimiter, register);
router.post('/login', loginLimiter, login);
router.post('/refresh-token', refreshToken);
router.post('/logout', protect, logout);
router.get('/me', protect, getMe);

export default router; 