import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import { UserRole } from '../types';

interface AuthRequest extends Request {
  user?: any;
}

export const protect = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ message: 'Nemate autorizaciju za pristup' });
    }

    const decoded: any = jwt.verify(token, process.env.JWT_SECRET || '');
    req.user = await User.findById(decoded.id).select('-password');

    if (!req.user) {
      return res.status(401).json({ message: 'Korisnik nije pronađen' });
    }

    next();
  } catch (error) {
    res.status(401).json({ message: 'Token nije validan' });
  }
};

export const authorize = (...roles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Nemate autorizaciju' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ 
        message: `Korisnik sa rolom ${req.user.role} nema pristup ovoj ruti` 
      });
    }

    next();
  };
}; 