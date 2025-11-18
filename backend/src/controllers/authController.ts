import { Request, Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import User from '../models/User';
import Company from '../models/Company';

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

export const register = async (req: Request, res: Response) => {
  try {
    const { firstName, lastName, email, password, companyName, companyType, role } = req.body;

    // Proveri da li korisnik već postoji
    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'Korisnik sa ovim email-om već postoji' });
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
        email: `info@${companyName.toLowerCase().replace(/\s+/g, '')}.com`,
        status: 'ACTIVE'
      });
      isFirstUser = true;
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
      email,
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
        role: user.role,
        company: company
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri registraciji', error: error.message });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    // Validacija
    if (!email || !password) {
      return res.status(400).json({ message: 'Unesite email i lozinku' });
    }

    // Proveri korisnika
    const user = await User.findOne({ email }).select('+password').populate('company');

    if (!user) {
      return res.status(401).json({ message: 'Pogrešni pristupni podaci' });
    }

    // Proveri lozinku
    const isPasswordMatch = await user.comparePassword(password);

    if (!isPasswordMatch) {
      return res.status(401).json({ message: 'Pogrešni pristupni podaci' });
    }

    // Ažuriraj vreme poslednjeg logovanja i generiši tokene
    user.lastLogin = new Date();
    
    const token = generateToken(String(user._id));
    const refreshToken = generateRefreshToken(String(user._id));
    
    // Sačuvaj refresh token u bazu
    user.refreshToken = refreshToken;
    user.refreshTokenExpire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dana
    await user.save();

    res.status(200).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        company: user.company
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri prijavljivanju', error: error.message });
  }
};

export const getMe = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user.id).populate('company');
    res.status(200).json({ success: true, user });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju podataka', error: error.message });
  }
};

// Refresh Token Endpoint
export const refreshToken = async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({ message: 'Refresh token nije prosleđen' });
    }

    // Verifikuj refresh token
    const secret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'default-refresh-secret';
    const decoded: any = jwt.verify(refreshToken, secret);

    // Pronađi korisnika
    const user = await User.findById(decoded.id).populate('company');

    if (!user) {
      return res.status(401).json({ message: 'Korisnik nije pronađen' });
    }

    // Proveri da li se refresh token poklapa sa onim u bazi
    if (user.refreshToken !== refreshToken) {
      return res.status(401).json({ message: 'Neispravan refresh token' });
    }

    // Proveri da li je refresh token istekao
    if (user.refreshTokenExpire && user.refreshTokenExpire < new Date()) {
      return res.status(401).json({ message: 'Refresh token je istekao' });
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
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        company: user.company
      }
    });
  } catch (error: any) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Neispravan ili istekao refresh token' });
    }
    res.status(500).json({ message: 'Greška pri refresh-u tokena', error: error.message });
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
      message: 'Uspešno ste se odjavili'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri odjavi', error: error.message });
  }
}; 