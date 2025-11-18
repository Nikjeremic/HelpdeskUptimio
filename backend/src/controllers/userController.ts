import { Request, Response } from 'express';
import User from '../models/User';
import Company from '../models/Company';
import bcrypt from 'bcryptjs';
import { notifyUserCreated } from '../utils/notificationService';
import { sendAccountCreatedEmail } from '../utils/emailService';
import { generateStrongPassword } from '../utils/passwordGenerator';
import { validateEmail, sanitizeEmail } from '../utils/emailValidator';

// Get all users
export const getUsers = async (req: any, res: Response) => {
  try {
    const { company, role, status } = req.query;
    
    let filter: any = {};
    
    // CLIENT_ADMIN vidi samo korisnike SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      filter.company = req.user.company;
    } else if (req.user.role === 'AGENT') {
      // AGENT takođe vidi samo korisnike svoje kompanije
      filter.company = req.user.company;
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
    res.status(500).json({ message: 'Greška pri preuzimanju korisnika', error: error.message });
  }
};

// Get single user
export const getUser = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.params.id)
      .populate('company', 'name type email')
      .select('-password');

    if (!user) {
      return res.status(404).json({ message: 'Korisnik nije pronađen' });
    }

    // CLIENT_ADMIN i AGENT mogu videti samo korisnike svoje kompanije
    if (['CLIENT_ADMIN', 'AGENT'].includes(req.user.role)) {
      if (user.company._id.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Nemate pristup korisnicima drugih kompanija' 
        });
      }
    }

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju korisnika', error: error.message });
  }
};

// Create new user
export const createUser = async (req: any, res: Response) => {
  try {
    const { firstName, lastName, email, password, role, company, status, phone, timezone, language, allowedCompanies, canViewAllCompanies } = req.body;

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
        message: 'Neispravan email',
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
      return res.status(400).json({ message: 'Korisnik sa ovim email-om već postoji' });
    }

    // CLIENT_ADMIN može kreirati korisnike SAMO u svojoj kompaniji
    let targetCompany = company;
    if (req.user.role === 'CLIENT_ADMIN') {
      targetCompany = req.user.company; // Forsira svoju kompaniju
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

    // CLIENT_ADMIN ne može kreirati SUPER_ADMIN-e
    if (req.user.role === 'CLIENT_ADMIN' && role === 'SUPER_ADMIN') {
      return res.status(403).json({ 
        message: 'You cannot create SUPER_ADMIN users' 
      });
    }

    // Generiši jaku lozinku ako nije prosleđena
    const userPassword = password || generateStrongPassword(16);
    
    // Loguj da je generisana lozinka (samo u development-u)
    if (!password && process.env.NODE_ENV === 'development') {
      console.log(`🔐 Generisana jaka lozinka za ${sanitizedEmail}`);
    }

    const user = await User.create({
      firstName,
      lastName,
      email: sanitizedEmail,
      password: userPassword, // Will be hashed by pre-save hook
      role: role || 'END_USER',
      company: targetCompany,
      status: status || 'ACTIVE',
      phone,
      timezone: timezone || 'Europe/Belgrade',
      language: language || 'sr',
      allowedCompanies: Array.isArray(allowedCompanies) ? allowedCompanies : undefined,
      canViewAllCompanies: !!canViewAllCompanies
    });

    // Remove password from response
    const userResponse = await User.findById(user._id)
      .populate('company', 'name type')
      .select('-password');

    if (!userResponse) {
      return res.status(500).json({ message: 'Greška pri kreiranju korisnika' });
    }

    // Pošalji notifikacije
    await notifyUserCreated(userResponse, req.user);

    // Pošalji email sa kredenacijama
    try {
      await sendAccountCreatedEmail(userResponse, userPassword);
      console.log(`📧 Email poslat korisniku: ${userResponse.email}`);
    } catch (emailError) {
      console.error('❌ Greška pri slanju email-a:', emailError);
      // Ne prekidaj proces kreiranja korisnika ako email ne uspe
    }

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
      return res.status(404).json({ message: 'Korisnik nije pronađen' });
    }

    // CLIENT_ADMIN može ažurirati samo korisnike SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (existingUser.company.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Možete ažurirati samo korisnike svoje kompanije' 
        });
      }
      
      // CLIENT_ADMIN ne može menjati ulogu u SUPER_ADMIN
      if (req.body.role === 'SUPER_ADMIN') {
        return res.status(403).json({ 
          message: 'Ne možete dodati SUPER_ADMIN ulogu' 
        });
      }
    }

    const { password, ...updateData } = req.body;
    if (updateData.allowedCompanies && !Array.isArray(updateData.allowedCompanies)) {
      delete updateData.allowedCompanies;
    }
    if (typeof updateData.canViewAllCompanies !== 'undefined') {
      updateData.canViewAllCompanies = !!updateData.canViewAllCompanies;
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
    res.status(500).json({ message: 'Greška pri ažuriranju korisnika', error: error.message });
  }
};

// Delete user
export const deleteUser = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'Korisnik nije pronađen' });
    }

    // SUPER_ADMIN može brisati bilo koga
    if (req.user.role !== 'SUPER_ADMIN') {
      // CLIENT_ADMIN može brisati samo korisnike SVOJE kompanije
      if (req.user.role === 'CLIENT_ADMIN') {
        if (user.company.toString() !== req.user.company.toString()) {
          return res.status(403).json({ 
            message: 'Možete brisati samo korisnike svoje kompanije' 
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
            message: 'Ne možete obrisati poslednjeg CLIENT_ADMIN-a kompanije' 
          });
        }
      }
    }

    await User.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Korisnik je uspešno obrisan'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri brisanju korisnika', error: error.message });
  }
};

// Reset user password
export const resetUserPassword = async (req: any, res: Response) => {
  try {
    const { password } = req.body;
    
    if (!password) {
      return res.status(400).json({ message: 'Unesite novu lozinku' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'Korisnik nije pronađen' });
    }

    // CLIENT_ADMIN može resetovati lozinke samo korisnicima SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (user.company.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Možete resetovati lozinke samo korisnicima svoje kompanije' 
        });
      }
    }

    user.password = password; // Will be hashed by pre-save hook
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Lozinka je uspešno resetovana'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri resetovanju lozinke', error: error.message });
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
          message: 'Možete videti samo korisnike svoje kompanije' 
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
    res.status(500).json({ message: 'Greška pri preuzimanju korisnika kompanije', error: error.message });
  }
};
