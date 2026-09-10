import { Request, Response } from 'express';
import User from '../models/User';
import Company from '../models/Company';
import bcrypt from 'bcryptjs';
import { notifyUserCreated } from '../utils/notificationService';
import { sendAccountActivationEmail } from '../utils/emailService';
import { generateStrongPassword } from '../utils/passwordGenerator';
import { validateEmail, sanitizeEmail } from '../utils/emailValidator';
import { deleteStoredImage, saveCompanyImage } from '../utils/imageStorage';
import { provisionCompanyUploads } from '../utils/companyUploads';
import { agentSeesCompany, idOf } from '../utils/ticketAccess';
import { getUsernameValidationError, normalizeUsername } from '../utils/username';
import { logAudit } from '../utils/auditLogger';
import crypto from 'crypto';

const isValidTimeZone = (value: unknown): value is string => {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const isUsernameTaken = async (username: string, excludeUserId?: string): Promise<boolean> => {
  const query: any = { username };
  if (excludeUserId) {
    query._id = { $ne: excludeUserId };
  }

  const existing = await User.findOne(query).select('_id');
  return !!existing;
};

const canManageUserUsername = (actor: any, target: any): boolean => {
  if (!actor || !target) {
    return false;
  }

  if (actor.role === 'SUPER_ADMIN') {
    return true;
  }

  const targetCompanyId = idOf(target.company);

  if (actor.role === 'CLIENT_ADMIN') {
    return targetCompanyId === idOf(actor.company);
  }

  if (actor.role === 'AGENT') {
    if (target.role === 'SUPER_ADMIN') {
      return false;
    }
    return agentSeesCompany(actor, targetCompanyId);
  }

  return false;
};

// Update own avatar
export const updateMyAvatar = async (req: any, res: Response) => {
  try {
    const { image } = req.body;

    if (!image) {
      return res.status(400).json({ message: 'Image was not provided' });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const company = await Company.findById(user.company);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const slug = await provisionCompanyUploads(company);
    const avatarPath = saveCompanyImage(slug, 'avatars', String(user._id), image);
    deleteStoredImage(user.avatar);
    user.avatar = avatarPath;
    await user.save();

    res.status(200).json({
      success: true,
      data: {
        avatar: user.avatar
      },
      message: 'Avatar updated successfully'
    });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Error uploading avatar' });
  }
};

// Remove own avatar
export const removeMyAvatar = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    deleteStoredImage(user.avatar);
    user.avatar = undefined;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Avatar removed'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error removing avatar', error: error.message });
  }
};

export const setMyUsername = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.username) {
      return res.status(403).json({
        message: 'Username is already set. Only a supervisor can change it.'
      });
    }

    const normalizedUsername = normalizeUsername(req.body.username);
    const usernameError = getUsernameValidationError(normalizedUsername);
    if (usernameError) {
      return res.status(400).json({ message: usernameError });
    }

    if (await isUsernameTaken(normalizedUsername, String(user._id))) {
      return res.status(400).json({ message: 'Username is already taken' });
    }

    user.username = normalizedUsername;
    await user.save();

    res.status(200).json({
      success: true,
      data: { username: user.username },
      message: 'Username set successfully'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error setting username', error: error.message });
  }
};

export const updateMyNotificationSettings = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (typeof req.body.notifyEmail === 'boolean') {
      user.notifyEmail = req.body.notifyEmail;
    }
    if (typeof req.body.notifyBrowser === 'boolean') {
      user.notifyBrowser = req.body.notifyBrowser;
    }
    if (typeof req.body.notifySound === 'boolean') {
      user.notifySound = req.body.notifySound;
    }

    await user.save();

    res.status(200).json({
      success: true,
      data: {
        notifyEmail: user.notifyEmail !== false,
        notifyBrowser: user.notifyBrowser !== false,
        notifySound: !!user.notifySound
      },
      message: 'Notification settings saved'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error saving notification settings', error: error.message });
  }
};

export const updateMyTimezone = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (req.body.timezoneAuto === true) {
      user.timezoneAuto = true;
      if (isValidTimeZone(req.body.timezone)) {
        user.timezone = req.body.timezone;
      }
    } else {
      if (!isValidTimeZone(req.body.timezone)) {
        return res.status(400).json({ message: 'Invalid timezone' });
      }
      user.timezone = req.body.timezone;
      user.timezoneAuto = false;
    }

    await user.save();

    res.status(200).json({
      success: true,
      data: {
        timezone: user.timezone,
        timezoneAuto: user.timezoneAuto !== false
      },
      message: 'Timezone saved'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error saving timezone', error: error.message });
  }
};

export const updateUserUsername = async (req: any, res: Response) => {
  try {
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isSelf = String(targetUser._id) === String(req.user.id);
    if (isSelf && targetUser.username) {
      return res.status(403).json({
        message: 'Username is already set. Only a supervisor can change it.'
      });
    }

    if (!isSelf && !canManageUserUsername(req.user, targetUser)) {
      return res.status(403).json({
        message: "You do not have permission to change this user's username"
      });
    }

    const normalizedUsername = normalizeUsername(req.body.username);
    const usernameError = getUsernameValidationError(normalizedUsername);
    if (usernameError) {
      return res.status(400).json({ message: usernameError });
    }

    if (await isUsernameTaken(normalizedUsername, String(targetUser._id))) {
      return res.status(400).json({ message: 'Username is already taken' });
    }

    targetUser.username = normalizedUsername;
    await targetUser.save();

    const user = await User.findById(targetUser._id)
      .populate('company', 'name type')
      .select('-password');

    res.status(200).json({
      success: true,
      data: user,
      message: 'Username updated successfully'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error updating username', error: error.message });
  }
};

const sendVerificationInvite = async (user: any) => {
  const activationToken = crypto.randomBytes(32).toString('hex');
  const hashedActivationToken = crypto.createHash('sha256').update(activationToken).digest('hex');

  user.emailVerified = false;
  user.emailVerificationToken = hashedActivationToken;
  user.emailVerificationExpire = new Date(Date.now() + 24 * 60 * 60 * 1000);
  user.emailVerificationLastSentAt = new Date();
  await user.save();

  const frontendUrl = process.env.CORS_ORIGIN || 'http://localhost:3000';
  const activationLink = `${frontendUrl}/activate-account?token=${activationToken}`;
  await sendAccountActivationEmail(user, activationLink);
};

export const getUsers = async (req: any, res: Response) => {
  try {
    const { company, role, status } = req.query;
    
    let filter: any = {};
    
    // CLIENT_ADMIN vidi samo korisnike SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      filter.company = req.user.company;
    } else if (req.user.role === 'AGENT') {
      if (req.user.canViewAllCompanies) {
        // vidi sve kompanije
      } else if (Array.isArray(req.user.allowedCompanies) && req.user.allowedCompanies.length > 0) {
        filter.company = { $in: req.user.allowedCompanies };
      } else {
        filter.company = req.user.company;
      }
    } else if (company) {
      // SUPER_ADMIN može filtrirati po kompaniji
      filter.company = company;
    }
    
    if (role) filter.role = role;
    if (status) filter.status = status;

    const users = await User.find(filter)
      .populate('company', 'name type')
      .select('-password');

    res.status(200).json({
      success: true,
      data: users
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching users', error: error.message });
  }
};

// Get single user
export const getUser = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.params.id)
      .populate('company', 'name type email')
      .select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (req.user.role === 'CLIENT_ADMIN') {
      if (idOf(user.company) !== idOf(req.user.company)) {
        return res.status(403).json({
          message: 'You cannot access users from other companies'
        });
      }
    }

    if (req.user.role === 'AGENT' && !agentSeesCompany(req.user, idOf(user.company))) {
      return res.status(403).json({
        message: 'You cannot access users from other companies'
      });
    }

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching users', error: error.message });
  }
};

// Create new user
export const createUser = async (req: any, res: Response) => {
  try {
    const { firstName, lastName, email, username, role, company, status, phone, timezone, language, allowedCompanies, canViewAllCompanies, canViewInvoices, canViewDeals } = req.body;

    // Debug logging
    console.log('📝 Create user request:', {
      firstName,
      lastName,
      email,
      role,
      company,
      requestUserRole: req.user?.role,
      requestUserCompany: req.user?.company
    });

    // Validiraj i sanitizuj email
    const sanitizedEmail = sanitizeEmail(email);
    const emailValidation = validateEmail(sanitizedEmail);
    
    if (!emailValidation.isValid) {
      return res.status(400).json({ 
        message: 'Invalid email',
        errors: emailValidation.errors 
      });
    }

    // Loguj upozorenja ako postoje
    if (emailValidation.warnings.length > 0) {
      console.log('⚠️ Email upozorenja:', emailValidation.warnings);
    }

    // Check if user already exists
    const userExists = await User.findOne({ email: sanitizedEmail });
    if (userExists) {
      return res.status(400).json({ message: 'A user with this email already exists' });
    }

    // CLIENT_ADMIN može kreirati korisnike SAMO u svojoj kompaniji
    let targetCompany = company;
    if (role === 'AGENT' || role === 'SUPER_ADMIN') {
      const ownerCompany = await Company.findOne({ isOwner: true });
      if (!ownerCompany) {
        return res.status(400).json({ message: 'Owner company is not configured' });
      }
      targetCompany = ownerCompany._id;
    } else if (req.user.role === 'CLIENT_ADMIN') {
      targetCompany = req.user.company;
    }

    // Check if company exists
    const companyExists = await Company.findById(targetCompany);
    if (!companyExists) {
      console.log('❌ Company not found:', targetCompany);
      return res.status(400).json({ message: 'Company not found' });
    }

    console.log('🏢 Company found:', {
      name: companyExists.name,
      type: companyExists.type,
      isOwner: companyExists.isOwner
    });

    // SUPER_ADMIN and AGENT can only be created in owner company
    if ((role === 'SUPER_ADMIN' || role === 'AGENT') && !companyExists.isOwner) {
      console.log('❌ Role restriction:', role, 'cannot be created in non-owner company');
      return res.status(403).json({ 
        message: 'SUPER_ADMIN and AGENT roles can only be created in the owner company' 
      });
    }

    // CLIENT_ADMIN ne može kreirati SUPER_ADMIN ili AGENT
    if (req.user.role === 'CLIENT_ADMIN' && (role === 'SUPER_ADMIN' || role === 'AGENT')) {
      return res.status(403).json({ 
        message: 'You cannot create SUPER_ADMIN or AGENT users' 
      });
    }

    if (role === 'AGENT' && !canViewAllCompanies) {
      const assignedCompanies = Array.isArray(allowedCompanies) ? allowedCompanies : [];
      if (assignedCompanies.length === 0) {
        return res.status(400).json({
          message: 'Select at least one company this agent can manage'
        });
      }
    }

    const userPassword = generateStrongPassword(24);
    const normalizedUsername = normalizeUsername(username);
    if (normalizedUsername) {
      const usernameError = getUsernameValidationError(normalizedUsername);
      if (usernameError) {
        return res.status(400).json({ message: usernameError });
      }

      if (await isUsernameTaken(normalizedUsername)) {
        return res.status(400).json({ message: 'Username is already taken' });
      }
    }

    const user = await User.create({
      firstName,
      lastName,
      email: sanitizedEmail,
      ...(normalizedUsername ? { username: normalizedUsername } : {}),
      password: userPassword, // Will be hashed by pre-save hook
      role: role || 'END_USER',
      company: targetCompany,
      status: status || 'ACTIVE',
      phone,
      timezone: timezone || 'Europe/Belgrade',
      timezoneAuto: false,
      language: 'en',
      allowedCompanies: Array.isArray(allowedCompanies) ? allowedCompanies : undefined,
      canViewAllCompanies: !!canViewAllCompanies,
      canViewInvoices: req.user.role === 'SUPER_ADMIN' && (role || 'END_USER') === 'CLIENT_ADMIN' && !!canViewInvoices,
      canViewDeals: req.user.role === 'SUPER_ADMIN' && (role || 'END_USER') === 'CLIENT_ADMIN' && !!canViewDeals,
      emailVerified: false
    });

    try {
      await sendVerificationInvite(user);
    } catch (emailError) {
      console.error('❌ Error sending activation email:', emailError);
      // Ne prekidaj proces kreiranja korisnika ako email ne uspe
    }

    // Remove password from response
    const userResponse = await User.findById(user._id)
      .populate('company', 'name type')
      .select('-password');

    if (!userResponse) {
      return res.status(500).json({ message: 'Error creating user' });
    }

    try {
      await notifyUserCreated(userResponse, req.user);
    } catch (notifyError: any) {
      console.error('❌ Error sending user-created notification:', notifyError.message);
    }

    console.log(`📧 Activation email processed for user: ${userResponse.email}`);

    res.status(201).json({
      success: true,
      data: userResponse
    });
  } catch (error: any) {
    console.error('❌ Error creating user:', error);
    res.status(500).json({ message: 'Error creating user', error: error.message });
  }
};

// Update user
export const updateUser = async (req: any, res: Response) => {
  try {
    // Prvo proveri da li korisnik postoji
    const existingUser = await User.findById(req.params.id);
    if (!existingUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    // CLIENT_ADMIN može ažurirati samo korisnike SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (existingUser.company.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'You can only update users in your company' 
        });
      }
      
      // CLIENT_ADMIN ne može menjati ulogu u SUPER_ADMIN
      if (req.body.role === 'SUPER_ADMIN') {
        return res.status(403).json({ 
          message: 'You cannot assign the SUPER_ADMIN role' 
        });
      }
    }

    const { password, ...updateData } = req.body;
    if ('username' in updateData) {
      const isSelf = String(existingUser._id) === String(req.user.id);
      const normalizedUsername = normalizeUsername(updateData.username);

      if (!normalizedUsername) {
        delete updateData.username;
      } else {
        if (isSelf && existingUser.username && existingUser.username !== normalizedUsername) {
          return res.status(403).json({
            message: 'Username is already set. Only a supervisor can change it.'
          });
        }

        const usernameError = getUsernameValidationError(normalizedUsername);
        if (usernameError) {
          return res.status(400).json({ message: usernameError });
        }

        if (await isUsernameTaken(normalizedUsername, String(existingUser._id))) {
          return res.status(400).json({ message: 'Username is already taken' });
        }

        updateData.username = normalizedUsername;
      }
    }
    if (updateData.allowedCompanies && !Array.isArray(updateData.allowedCompanies)) {
      delete updateData.allowedCompanies;
    }
    if (typeof updateData.canViewAllCompanies !== 'undefined') {
      updateData.canViewAllCompanies = !!updateData.canViewAllCompanies;
    }
    if ('timezone' in updateData) {
      if (!isValidTimeZone(updateData.timezone)) {
        delete updateData.timezone;
      } else {
        updateData.timezoneAuto = false;
      }
    }
    if (req.user.role !== 'SUPER_ADMIN') {
      delete updateData.canViewInvoices;
      delete updateData.canViewDeals;
    } else {
      const nextRole = updateData.role || existingUser.role;
      if (nextRole !== 'CLIENT_ADMIN') {
        updateData.canViewInvoices = false;
        updateData.canViewDeals = false;
      } else {
        if ('canViewInvoices' in updateData) {
          updateData.canViewInvoices = !!updateData.canViewInvoices;
        } else {
          delete updateData.canViewInvoices;
        }
        if ('canViewDeals' in updateData) {
          updateData.canViewDeals = !!updateData.canViewDeals;
        } else {
          delete updateData.canViewDeals;
        }
      }
    }

    const nextRole = updateData.role || existingUser.role;
    if (nextRole === 'AGENT' || nextRole === 'SUPER_ADMIN') {
      const ownerCompany = await Company.findOne({ isOwner: true });
      if (!ownerCompany) {
        return res.status(400).json({ message: 'Owner company is not configured' });
      }
      updateData.company = ownerCompany._id;
    }

    if (nextRole === 'AGENT') {
      const nextCanViewAll = typeof updateData.canViewAllCompanies !== 'undefined'
        ? !!updateData.canViewAllCompanies
        : !!existingUser.canViewAllCompanies;
      const nextAllowed = Array.isArray(updateData.allowedCompanies)
        ? updateData.allowedCompanies
        : (existingUser.allowedCompanies || []);
      if (!nextCanViewAll && nextAllowed.length === 0) {
        return res.status(400).json({
          message: 'Select at least one company this agent can manage'
        });
      }
    }
    
    // If password is being updated, hash it
    if (password) {
      const salt = await bcrypt.genSalt(10);
      updateData.password = await bcrypt.hash(password, salt);
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    ).populate('company', 'name type').select('-password');

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error updating user', error: error.message });
  }
};

// Delete user
export const deleteUser = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // SUPER_ADMIN može brisati bilo koga
    if (req.user.role !== 'SUPER_ADMIN') {
      // CLIENT_ADMIN može brisati samo korisnike SVOJE kompanije
      if (req.user.role === 'CLIENT_ADMIN') {
        if (user.company.toString() !== req.user.company.toString()) {
          return res.status(403).json({ 
            message: 'You can only delete users in your company' 
          });
        }
      }

      // Prevent deletion of the last CLIENT_ADMIN in a company
      if (user.role === 'CLIENT_ADMIN') {
        const adminCount = await User.countDocuments({ 
          company: user.company, 
          role: 'CLIENT_ADMIN' 
        });
        
        if (adminCount <= 1) {
          return res.status(400).json({ 
            message: 'You cannot delete the last CLIENT_ADMIN of the company' 
          });
        }
      }
    }

    await User.findByIdAndDelete(req.params.id);

    await logAudit({
      req,
      action: 'USER_DELETED',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: `${user.firstName} ${user.lastName} <${user.email}>`,
      metadata: { role: user.role, company: String(user.company) }
    });

    res.status(200).json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error deleting user', error: error.message });
  }
};

// Reset user password
export const resetUserPassword = async (req: any, res: Response) => {
  try {
    const { password } = req.body;
    
    if (!password) {
      return res.status(400).json({ message: 'Enter a new password' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // CLIENT_ADMIN može resetovati lozinke samo korisnicima SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (user.company.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'You can only reset passwords for users in your company' 
        });
      }
    }

    user.password = password; // Will be hashed by pre-save hook
    await user.save();

    await logAudit({
      req,
      action: 'PASSWORD_RESET',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: `${user.firstName} ${user.lastName} <${user.email}>`
    });

    res.status(200).json({
      success: true,
      message: 'Password reset successfully'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error resetting password', error: error.message });
  }
};

export const resendVerificationEmail = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.params.id).select('+emailVerificationToken +emailVerificationExpire');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (req.user.role === 'CLIENT_ADMIN' && user.company.toString() !== req.user.company.toString()) {
      return res.status(403).json({ message: 'You can only send verification to users in your company' });
    }

    if (user.emailVerified) {
      return res.status(400).json({ message: 'User has already verified their email' });
    }

    const now = Date.now();
    const cooldownMs = 60 * 1000;
    const hourMs = 60 * 60 * 1000;
    const maxPerHour = 5;

    if (user.emailVerificationLastSentAt) {
      const elapsed = now - new Date(user.emailVerificationLastSentAt).getTime();
      if (elapsed < cooldownMs) {
        const retryAfter = Math.ceil((cooldownMs - elapsed) / 1000);
        return res.status(429).json({
          message: `Wait ${retryAfter}s before resending verification.`,
          retryAfter
        });
      }
    }

    const windowStart = user.emailVerificationHourWindowStart
      ? new Date(user.emailVerificationHourWindowStart).getTime()
      : 0;

    if (!windowStart || now - windowStart >= hourMs) {
      user.emailVerificationHourWindowStart = new Date(now);
      user.emailVerificationHourCount = 0;
    }

    if ((user.emailVerificationHourCount || 0) >= maxPerHour) {
      const retryAfter = Math.ceil((hourMs - (now - windowStart)) / 1000);
      return res.status(429).json({
        message: 'The limit of 5 verification emails per hour has been reached. Try again later.',
        retryAfter
      });
    }

    user.emailVerificationHourCount = (user.emailVerificationHourCount || 0) + 1;
    await sendVerificationInvite(user);

    await logAudit({
      req,
      action: 'RESEND_VERIFICATION',
      resourceType: 'USER',
      resourceId: String(user._id),
      resourceLabel: user.email
    });

    res.status(200).json({
      success: true,
      message: 'Verification email has been resent. The link is valid for 24 hours.'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error resending verification', error: error.message });
  }
};

// Get users by company
export const getUsersByCompany = async (req: any, res: Response) => {
  try {
    const companyId = req.params.companyId;
    
    // CLIENT_ADMIN može dobiti samo korisnike SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (companyId !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'You can only view users in your company' 
        });
      }
    }
    
    const users = await User.find({ company: companyId })
      .populate('company', 'name type')
      .select('-password');

    res.status(200).json({
      success: true,
      data: users
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching company users', error: error.message });
  }
};
