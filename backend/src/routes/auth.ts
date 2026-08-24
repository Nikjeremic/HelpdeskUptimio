import express from 'express';
import {
  register,
  login,
  getMe,
  refreshToken,
  logout,
  changePassword,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  regenerateRecoveryCodes,
  verifyTwoFactorLogin,
  activateAccount
} from '../controllers/authController';
import { protect } from '../middleware/auth';
import { loginLimiter, registrationLimiter } from '../middleware/rateLimiter';

const router = express.Router();

router.post('/register', registrationLimiter, register);
router.post('/login', loginLimiter, login);
router.post('/verify-2fa-login', loginLimiter, verifyTwoFactorLogin);
router.post('/activate-account', activateAccount);
router.post('/refresh-token', refreshToken);
router.post('/logout', protect, logout);
router.put('/change-password', protect, changePassword);
router.post('/2fa/setup', protect, setupTwoFactor);
router.post('/2fa/enable', protect, enableTwoFactor);
router.post('/2fa/disable', protect, disableTwoFactor);
router.post('/2fa/recovery/regenerate', protect, regenerateRecoveryCodes);
router.get('/me', protect, getMe);

export default router; 