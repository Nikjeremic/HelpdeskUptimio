import { Request, Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import User from '../models/User';
import Company from '../models/Company';
import { logAudit } from '../utils/auditLogger';
import { provisionCompanyUploads } from '../utils/companyUploads';
import {
  clearExpiredLock,
  clearLoginAttempts,
  getLockMessage,
  isAccountLocked,
  registerFailedLogin
} from '../utils/loginLock';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  hashRecoveryCodes,
  normalizeRecoveryCode
} from '../utils/recoveryCodes';

// Access token - kratak (15 minuta)
const generateToken = (id: string): string => {
  const secret = process.env.JWT_SECRET || 'default-secret-key';
  return jwt.sign({ id }, secret, {
    expiresIn: '15m' // 15 minuta
  } as SignOptions);
};

// Refresh token - duži (7 dana)
const generateRefreshToken = (id: string): string => {
  const secret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'default-refresh-secret';
  return jwt.sign({ id }, secret, {
    expiresIn: '7d' // 7 dana
  } as SignOptions);
};

const generateTwoFactorTempToken = (id: string): string => {
  const secret = process.env.JWT_2FA_SECRET || process.env.JWT_SECRET || 'default-2fa-secret';
  return jwt.sign({ id, purpose: '2fa-login' }, secret, {
    expiresIn: '10m'
  } as SignOptions);
};

const verifyTwoFactorTempToken = (token: string): any => {
  const secret = process.env.JWT_2FA_SECRET || process.env.JWT_SECRET || 'default-2fa-secret';
  return jwt.verify(token, secret);
};

const serializeAuthUser = (user: any) => ({
  _id: user._id,
  id: user._id,
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  username: user.username,
  role: user.role,
  avatar: user.avatar,
  twoFactorEnabled: user.twoFactorEnabled,
  twoFactorRecoveryCodesRemaining: user.twoFactorRecoveryCodesRemaining || 0,
  notifyEmail: user.notifyEmail !== false,
  notifyBrowser: user.notifyBrowser !== false,
  notifySound: !!user.notifySound,
  canViewInvoices: !!user.canViewInvoices,
  canViewDeals: !!user.canViewDeals,
  timezone: user.timezone || 'Europe/Belgrade',
  timezoneAuto: user.timezoneAuto !== false,
  company: user.company
});

const consumeRecoveryCode = (user: any, code: string): boolean => {
  const hashed = hashRecoveryCode(code);
  const codes: string[] = user.twoFactorRecoveryCodes || [];
  const index = codes.indexOf(hashed);
  if (index === -1) {
    return false;
  }

  codes.splice(index, 1);
  user.twoFactorRecoveryCodes = codes;
  user.twoFactorRecoveryCodesRemaining = codes.length;
  return true;
};

const verifyTotpOrRecovery = (user: any, code: string): { ok: boolean; usedRecovery: boolean } => {
  const cleaned = String(code || '').replace(/\s+/g, '');

  if (/^\d{6}$/.test(cleaned) && user.twoFactorSecret) {
    const totpOk = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: 'base32',
      token: cleaned,
      window: 1
    });

    if (totpOk) {
      return { ok: true, usedRecovery: false };
    }
  }

  if (normalizeRecoveryCode(cleaned).length >= 8 && consumeRecoveryCode(user, cleaned)) {
    return { ok: true, usedRecovery: true };
  }

  return { ok: false, usedRecovery: false };
};

const assignRecoveryCodes = (user: any): string[] => {
  const codes = generateRecoveryCodes();
  user.twoFactorRecoveryCodes = hashRecoveryCodes(codes);
  user.twoFactorRecoveryCodesRemaining = codes.length;
  return codes;
};

const issueAuthSession = async (user: any, res: Response) => {
  user.lastLogin = new Date();
  clearLoginAttempts(user);

  const token = generateToken(String(user._id));
  const refreshToken = generateRefreshToken(String(user._id));
  user.refreshToken = refreshToken;
  user.refreshTokenExpire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await user.save();

  res.status(200).json({
    success: true,
    token,
    refreshToken,
    user: serializeAuthUser(user)
  });
};

export const register = async (req: Request, res: Response) => {
  try {
    const { firstName, lastName, email, password, companyName, companyType, role } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    // Proveri da li korisnik već postoji
    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.status(400).json({ message: 'A user with this email already exists' });
    }
    // Kreiraj kompaniju ako ne postoji
    let company = await Company.findOne({ email: `info@${companyName.toLowerCase().replace(/\s+/g, '')}.com` });
    
    let isFirstUser = false;
    if (!company) {
      // Check if this is the first company in the system (Owner company)
      const existingCompaniesCount = await Company.countDocuments();
      const isOwnerCompany = existingCompaniesCount === 0;
      
      company = await Company.create({
        name: companyName,
        type: isOwnerCompany ? 'SERVICE_PROVIDER' : 'CLIENT',
        isOwner: isOwnerCompany,
        modules: isOwnerCompany ? { projects: true } : undefined,
        email: `info@${companyName.toLowerCase().replace(/\s+/g, '')}.com`,
        status: 'ACTIVE'
      });
      isFirstUser = true;
      await provisionCompanyUploads(company);
    }

    // Proveri da li je ovo prvi korisnik kompanije
    if (!isFirstUser) {
      const existingUsers = await User.countDocuments({ company: company._id });
      isFirstUser = existingUsers === 0;
    }

    // Kreiraj korisnika - prvi korisnik kompanije je automatski CLIENT_ADMIN
    const userRole = role || (isFirstUser ? 'CLIENT_ADMIN' : 'END_USER');
    
    const user = await User.create({
      firstName,
      lastName,
      email: normalizedEmail,
      password,
      company: company._id,
      role: userRole
    });

    const token = generateToken(String(user._id));
    const refreshToken = generateRefreshToken(String(user._id));
    
    // Sačuvaj refresh token u bazu
    user.refreshToken = refreshToken;
    user.refreshTokenExpire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dana
    await user.save();

    res.status(201).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        username: user.username,
        role: user.role,
        avatar: user.avatar,
        twoFactorEnabled: user.twoFactorEnabled,
        notifyEmail: user.notifyEmail !== false,
        notifyBrowser: user.notifyBrowser !== false,
        notifySound: !!user.notifySound,
        company: company
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error during registration', error: error.message });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, identifier, password } = req.body;
    const loginIdentifier = String(identifier || email || '').trim().toLowerCase();

    if (!loginIdentifier || !password) {
      return res.status(400).json({ message: 'Enter email/username and password' });
    }

    const user = await User.findOne({
      $or: [{ email: loginIdentifier }, { username: loginIdentifier }]
    }).select('+password +twoFactorSecret +twoFactorRecoveryCodes').populate('company');

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    clearExpiredLock(user);

    if (isAccountLocked(user)) {
      return res.status(423).json({ message: getLockMessage(user) });
    }

    if (user.status && user.status !== 'ACTIVE') {
      return res.status(403).json({ message: 'Account is not active. Contact an administrator.' });
    }

    if (user.emailVerified === false) {
      return res.status(403).json({ message: 'You must verify your email and set a password before signing in.' });
    }

    const isPasswordMatch = await user.comparePassword(password);
    if (!isPasswordMatch) {
      const lockedNow = await registerFailedLogin(user);
      if (lockedNow) {
        await logAudit({
          req,
          actor: user,
          action: 'ACCOUNT_LOCKED',
          resourceType: 'AUTH',
          resourceId: String(user._id),
          resourceLabel: user.email,
          metadata: { reason: 'too_many_failed_logins' }
        });
        return res.status(423).json({ message: getLockMessage(user) });
      }

      const remaining = Math.max(0, 5 - (user.loginAttempts || 0));
      return res.status(401).json({
        message: remaining > 0
          ? `Invalid credentials. Attempts remaining: ${remaining}`
          : 'Invalid credentials'
      });
    }

    if (user.twoFactorEnabled && user.twoFactorSecret) {
      const twoFactorTempToken = generateTwoFactorTempToken(String(user._id));

      return res.status(200).json({
        success: true,
        requiresTwoFactor: true,
        twoFactorTempToken,
        message: 'Enter a code from your authenticator app or a recovery code'
      });
    }

    await issueAuthSession(user, res);
  } catch (error: any) {
    res.status(500).json({ message: 'Error signing in', error: error.message });
  }
};

export const getMe = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id).populate('company');
    res.status(200).json({ success: true, user });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching data', error: error.message });
  }
};

// Refresh Token Endpoint
export const refreshToken = async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({ message: 'Refresh token was not provided' });
    }

    // Verifikuj refresh token
    const secret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'default-refresh-secret';
    const decoded: any = jwt.verify(refreshToken, secret);

    // Pronađi korisnika
    const user = await User.findById(decoded.id).populate('company');

    if (!user) {
      return res.status(401).json({ message: 'User not found' });
    }

    // Proveri da li se refresh token poklapa sa onim u bazi
    if (user.refreshToken !== refreshToken) {
      return res.status(401).json({ message: 'Invalid refresh token' });
    }

    // Proveri da li je refresh token istekao
    if (user.refreshTokenExpire && user.refreshTokenExpire < new Date()) {
      return res.status(401).json({ message: 'Refresh token has expired' });
    }

    // Generiši novi access token
    const newToken = generateToken(String(user._id));

    // Opciono: Generiši novi refresh token (refresh token rotation)
    const newRefreshToken = generateRefreshToken(String(user._id));
    user.refreshToken = newRefreshToken;
    user.refreshTokenExpire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await user.save();

    res.status(200).json({
      success: true,
      token: newToken,
      refreshToken: newRefreshToken,
      user: serializeAuthUser(user)
    });
  } catch (error: any) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Invalid or expired refresh token' });
    }
    res.status(500).json({ message: 'Error refreshing token', error: error.message });
  }
};

export const changePassword = async (req: any, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Enter your current and new password' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters' });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isPasswordMatch = await user.comparePassword(currentPassword);
    if (!isPasswordMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password changed successfully'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error changing password', error: error.message });
  }
};

export const setupTwoFactor = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id).select('+twoFactorSecret +twoFactorTempSecret');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const issuer = 'Uptimio Helpdesk';
    const label = `${issuer}:${user.email}`;
    const secret = speakeasy.generateSecret({
      name: label,
      issuer,
      length: 20
    });

    user.twoFactorTempSecret = secret.base32;
    await user.save();

    const qrCodeDataUrl = await QRCode.toDataURL(secret.otpauth_url || '');

    res.status(200).json({
      success: true,
      data: {
        secret: secret.base32,
        qrCodeDataUrl,
        manualEntryKey: secret.base32
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error setting up 2FA', error: error.message });
  }
};

export const enableTwoFactor = async (req: any, res: Response) => {
  try {
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ message: 'Enter the 2FA code' });
    }

    const user = await User.findById(req.user.id).select('+twoFactorSecret +twoFactorTempSecret +twoFactorRecoveryCodes');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.twoFactorTempSecret) {
      return res.status(400).json({ message: 'Start 2FA setup first' });
    }

    const verified = speakeasy.totp.verify({
      secret: user.twoFactorTempSecret,
      encoding: 'base32',
      token: String(code).replace(/\s+/g, ''),
      window: 1
    });

    if (!verified) {
      return res.status(400).json({ message: 'Invalid 2FA code' });
    }

    user.twoFactorSecret = user.twoFactorTempSecret;
    user.twoFactorTempSecret = undefined;
    user.twoFactorEnabled = true;
    const recoveryCodes = assignRecoveryCodes(user);
    await user.save();

    await logAudit({
      req,
      action: 'TWO_FACTOR_ENABLED',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: user.email
    });

    res.status(200).json({
      success: true,
      message: '2FA has been enabled. Save the recovery codes in a safe place.',
      data: {
        recoveryCodes,
        twoFactorRecoveryCodesRemaining: recoveryCodes.length
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error enabling 2FA', error: error.message });
  }
};

export const disableTwoFactor = async (req: any, res: Response) => {
  try {
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ message: 'Enter a 2FA or recovery code to disable' });
    }

    const user = await User.findById(req.user.id).select('+twoFactorSecret +twoFactorRecoveryCodes');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      return res.status(400).json({ message: '2FA is not enabled' });
    }

    const verification = verifyTotpOrRecovery(user, code);
    if (!verification.ok) {
      return res.status(400).json({ message: 'Invalid 2FA or recovery code' });
    }

    user.twoFactorEnabled = false;
    user.twoFactorSecret = undefined;
    user.twoFactorTempSecret = undefined;
    user.twoFactorRecoveryCodes = [];
    user.twoFactorRecoveryCodesRemaining = 0;
    await user.save();

    await logAudit({
      req,
      action: 'TWO_FACTOR_DISABLED',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: user.email,
      metadata: { usedRecovery: verification.usedRecovery }
    });

    res.status(200).json({
      success: true,
      message: '2FA has been disabled'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error disabling 2FA', error: error.message });
  }
};

export const regenerateRecoveryCodes = async (req: any, res: Response) => {
  try {
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ message: 'Enter a 2FA code to generate new recovery codes' });
    }

    const user = await User.findById(req.user.id).select('+twoFactorSecret +twoFactorRecoveryCodes');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      return res.status(400).json({ message: '2FA is not enabled' });
    }

    const verified = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: 'base32',
      token: String(code).replace(/\s+/g, ''),
      window: 1
    });

    if (!verified) {
      return res.status(400).json({ message: 'Invalid 2FA code' });
    }

    const recoveryCodes = assignRecoveryCodes(user);
    await user.save();

    await logAudit({
      req,
      action: 'TWO_FACTOR_RECOVERY_REGENERATED',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: user.email
    });

    res.status(200).json({
      success: true,
      message: 'New recovery codes have been generated. The old ones are no longer valid.',
      data: {
        recoveryCodes,
        twoFactorRecoveryCodesRemaining: recoveryCodes.length
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error generating recovery codes', error: error.message });
  }
};

export const verifyTwoFactorLogin = async (req: Request, res: Response) => {
  try {
    const { twoFactorTempToken, code } = req.body;

    if (!twoFactorTempToken || !code) {
      return res.status(400).json({ message: 'Temporary token or 2FA code is missing' });
    }

    const decoded: any = verifyTwoFactorTempToken(twoFactorTempToken);
    if (decoded.purpose !== '2fa-login') {
      return res.status(401).json({ message: 'Invalid 2FA token' });
    }

    const user = await User.findById(decoded.id)
      .select('+twoFactorSecret +twoFactorRecoveryCodes')
      .populate('company');
    if (!user) {
      return res.status(401).json({ message: 'User not found' });
    }

    clearExpiredLock(user);
    if (isAccountLocked(user)) {
      return res.status(423).json({ message: getLockMessage(user) });
    }

    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      return res.status(400).json({ message: '2FA is not enabled for this user' });
    }

    const verification = verifyTotpOrRecovery(user, code);
    if (!verification.ok) {
      const lockedNow = await registerFailedLogin(user);
      if (lockedNow) {
        await logAudit({
          req,
          actor: user,
          action: 'ACCOUNT_LOCKED',
          resourceType: 'AUTH',
          resourceId: String(user._id),
          resourceLabel: user.email,
          metadata: { reason: 'too_many_failed_2fa' }
        });
        return res.status(423).json({ message: getLockMessage(user) });
      }

      return res.status(401).json({ message: 'Invalid 2FA or recovery code' });
    }

    await issueAuthSession(user, res);
  } catch (error: any) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: '2FA session expired. Sign in again.' });
    }

    res.status(500).json({ message: 'Error verifying 2FA', error: error.message });
  }
};

export const activateAccount = async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ message: 'Token and password are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const user = await User.findOne({
      emailVerificationToken: hashedToken,
      emailVerificationExpire: { $gt: new Date() }
    }).select('+emailVerificationToken +emailVerificationExpire');

    if (!user) {
      return res.status(400).json({ message: 'Verification link is invalid or has expired' });
    }

    user.password = password;
    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpire = undefined;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Email verified successfully. You can sign in.'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error activating account', error: error.message });
  }
};

// Logout - invalidira refresh token
export const logout = async (req: any, res: Response) => {
  try {
    const userId = req.user.id;
    
    // Invalidira refresh token u bazi
    await User.findByIdAndUpdate(userId, {
      refreshToken: undefined,
      refreshTokenExpire: undefined
    });

    res.status(200).json({
      success: true,
      message: 'You have been signed out'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error signing out', error: error.message });
  }
}; 