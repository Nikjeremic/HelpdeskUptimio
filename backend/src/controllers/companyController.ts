import { Request, Response } from 'express';
import Company from '../models/Company';
import User from '../models/User';
import { sendCompanyWelcomeEmail } from '../utils/emailService';

// Get all companies
export const getCompanies = async (req: any, res: Response) => {
  try {
    let filter: any = {};
    
    // CLIENT_ADMIN vidi SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      filter._id = req.user.company;
    }
    // SUPER_ADMIN vidi sve kompanije
    
    const companies = await Company.find(filter);
    res.status(200).json({
      success: true,
      data: companies
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju kompanija', error: error.message });
  }
};

// Get single company
export const getCompany = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Kompanija nije pronađena' });
    }

    // CLIENT_ADMIN može videti SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      if (String(company._id) !== String(req.user.company)) {
        return res.status(403).json({ 
          message: 'Možete videti samo svoju kompaniju' 
        });
      }
    }

    res.status(200).json({
      success: true,
      data: company
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju kompanije', error: error.message });
  }
};

// Create new company
export const createCompany = async (req: any, res: Response) => {
  try {
    const { name, type, email, phone, address, status } = req.body;

    // Check if company with same email already exists
    const existingCompany = await Company.findOne({ email });
    if (existingCompany) {
      return res.status(400).json({ message: 'Company with this email already exists' });
    }

    // Get the user's company to check if it's the owner company
    const userCompany = await Company.findById(req.user.company);
    
    // Only owner company can create client companies
    // New companies created through the system are always CLIENT type
    if (!userCompany?.isOwner && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ 
        message: 'Only owner company can create new companies' 
      });
    }

    const company = await Company.create({
      name,
      type: 'CLIENT', // Companies created via UI are always CLIENT
      isOwner: false, // Only first registered company is owner
      parentCompany: userCompany?.isOwner ? userCompany._id : undefined,
      email,
      phone,
      // Company schema expects an object for address; allow simple string as street
      address: typeof address === 'string' ? { street: address } : address,
      status: status || 'ACTIVE'
    });

    // Send welcome email to the company
    try {
      await sendCompanyWelcomeEmail(company);
      console.log(`📧 Welcome email sent to company: ${company.email}`);
    } catch (emailError) {
      console.error('❌ Error sending welcome email:', emailError);
      // Don't fail company creation if email fails
    }

    res.status(201).json({
      success: true,
      data: company
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error creating company', error: error.message });
  }
};

// Update company
export const updateCompany = async (req: any, res: Response) => {
  try {
    const existingCompany = await Company.findById(req.params.id);
    
    if (!existingCompany) {
      return res.status(404).json({ message: 'Kompanija nije pronađena' });
    }

    // CLIENT_ADMIN može ažurirati SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      if (String(existingCompany._id) !== String(req.user.company)) {
        return res.status(403).json({ 
          message: 'Možete ažurirati samo svoju kompaniju' 
        });
      }
    }

    const company = await Company.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    res.status(200).json({
      success: true,
      data: company
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri ažuriranju kompanije', error: error.message });
  }
};

// Delete company
export const deleteCompany = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Kompanija nije pronađena' });
    }

    // SUPER_ADMIN može obrisati bilo koju kompaniju
    if (req.user.role !== 'SUPER_ADMIN') {
      // Check if company has users
      const userCount = await User.countDocuments({ company: company._id });
      if (userCount > 0) {
        return res.status(400).json({ 
          message: `Kompanija ima ${userCount} korisnika. Prvo uklonite sve korisnike pre brisanja kompanije.` 
        });
      }
    } else {
      // SUPER_ADMIN briše kompaniju i sve njene korisnike
      await User.deleteMany({ company: company._id });
    }

    await Company.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Kompanija je uspešno obrisana'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri brisanju kompanije', error: error.message });
  }
};

// Get company statistics
export const getCompanyStats = async (req: any, res: Response) => {
  try {
    const companyId = req.params.id;
    
    // CLIENT_ADMIN može dobiti statistike SAMO svoje kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (companyId !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Možete videti statistike samo svoje kompanije' 
        });
      }
    }
    
    const userCount = await User.countDocuments({ company: companyId });
    const activeUsers = await User.countDocuments({ company: companyId, status: 'ACTIVE' });
    
    // You can add more statistics here like ticket counts, etc.
    
    res.status(200).json({
      success: true,
      data: {
        totalUsers: userCount,
        activeUsers,
        inactiveUsers: userCount - activeUsers
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju statistika', error: error.message });
  }
};
