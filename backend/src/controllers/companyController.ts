import { Request, Response } from 'express';
import Company from '../models/Company';
import User from '../models/User';
import { sendCompanyWelcomeEmail } from '../utils/emailService';
import { deleteStoredImage, saveCompanyImage } from '../utils/imageStorage';
import { logAudit } from '../utils/auditLogger';
import { provisionCompanyUploads, removeCompanyUploadDirs } from '../utils/companyUploads';
import { sanitizeBranding } from '../utils/branding';
import { sanitizeBilling } from '../utils/companyBilling';
import {
  buildCompanyTicketExport,
  countCompanyTickets,
  deleteCompanyTicketData,
  importCompanyTickets
} from '../utils/ticketPortability';
import {
  buildCompanyProjectExport,
  countCompanyProjectData,
  deleteCompanyProjectData,
  importCompanyProjects
} from '../utils/projectPortability';

const canManageCompany = (req: any, companyId: string): boolean => {
  if (req.user.role === 'SUPER_ADMIN') {
    return true;
  }

  if (req.user.role === 'CLIENT_ADMIN') {
    return String(req.user.company) === String(companyId);
  }

  return false;
};

// Get all companies
export const getCompanies = async (req: any, res: Response) => {
  try {
    let filter: any = {};
    
    // CLIENT_ADMIN vidi SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      filter._id = req.user.company;
    } else if (req.user.role === 'AGENT') {
      if (req.user.canViewAllCompanies) {
        // vidi sve kompanije
      } else if (Array.isArray(req.user.allowedCompanies) && req.user.allowedCompanies.length > 0) {
        filter._id = { $in: req.user.allowedCompanies };
      } else {
        filter._id = req.user.company;
      }
    }
    // SUPER_ADMIN vidi sve kompanije
    
    const companies = await Company.find(filter);
    res.status(200).json({
      success: true,
      data: companies
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching companies', error: error.message });
  }
};

// Get single company
export const getCompany = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // CLIENT_ADMIN može videti SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      if (String(company._id) !== String(req.user.company)) {
        return res.status(403).json({ 
          message: 'You can only view your own company' 
        });
      }
    }

    res.status(200).json({
      success: true,
      data: company
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching company', error: error.message });
  }
};

// Create new company
export const createCompany = async (req: any, res: Response) => {
  try {
    const { name, email, phone, address, status, branding, billing } = req.body;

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
      status: status || 'ACTIVE',
      branding: sanitizeBranding(branding),
      billing: sanitizeBilling(billing, { includeIssuerFields: false })
    });

    try {
      await provisionCompanyUploads(company);
    } catch (folderError: any) {
      console.error('❌ Could not create company upload folders:', folderError.message);
    }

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
      return res.status(404).json({ message: 'Company not found' });
    }

    // CLIENT_ADMIN može ažurirati SAMO svoju kompaniju
    if (req.user.role === 'CLIENT_ADMIN') {
      if (String(existingCompany._id) !== String(req.user.company)) {
        return res.status(403).json({ 
          message: 'You can only update your own company' 
        });
      }
    }

    const { name, email, phone, address, status, branding, billing, modules } = req.body;
    const update: Record<string, unknown> = {};

    if (name !== undefined) update.name = name;
    if (email !== undefined) update.email = email;
    if (phone !== undefined) update.phone = phone;
    if (status !== undefined) update.status = status;
    if (address !== undefined) {
      update.address = typeof address === 'string' ? { street: address } : address;
    }
    if (branding !== undefined) {
      update.branding = sanitizeBranding(branding) || {};
    }
    if (existingCompany.isOwner) {
      update.modules = {
        ...(existingCompany.toObject().modules || {}),
        projects: true
      };
    } else if (modules !== undefined && req.user.role === 'SUPER_ADMIN') {
      update.modules = {
        ...(existingCompany.toObject().modules || {}),
        projects: !!modules.projects,
        ...(modules.projects ? { projectsHidden: false } : {})
      };
    }
    if (billing !== undefined && req.user.role === 'SUPER_ADMIN') {
      const sanitized = sanitizeBilling(billing, {
        includeIssuerFields: Boolean(existingCompany.isOwner)
      });
      if (sanitized) {
        const currentBilling = existingCompany.toObject().billing || {};
        update.billing = {
          ...currentBilling,
          ...sanitized
        };
      }
    }

    const company = await Company.findByIdAndUpdate(
      req.params.id,
      update,
      { new: true, runValidators: true }
    );

    res.status(200).json({
      success: true,
      data: company
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error updating company', error: error.message });
  }
};

// Delete company
export const deleteCompany = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (company.isOwner) {
      return res.status(400).json({
        message: 'The owner company (Uptimio) cannot be deleted.'
      });
    }

    if (String(company._id) === String(req.user.company)) {
      return res.status(400).json({
        message: 'You cannot delete the company you are signed into.'
      });
    }

    const ticketCount = await countCompanyTickets(String(company._id));
    const deleteTickets = req.body?.deleteTickets === true || req.query?.deleteTickets === 'true';

    if (ticketCount > 0 && !deleteTickets) {
      return res.status(400).json({
        message: `This company has ${ticketCount} tickets. Export them first, or confirm deleting the tickets.`,
        ticketCount,
        requiresTicketConfirmation: true
      });
    }

    let deletedTickets = 0;
    if (deleteTickets) {
      deletedTickets = await deleteCompanyTicketData(String(company._id));
    }

    if (req.user.role !== 'SUPER_ADMIN') {
      const userCount = await User.countDocuments({ company: company._id });
      if (userCount > 0) {
        return res.status(400).json({ 
          message: `The company has ${userCount} users. Remove all users before deleting the company.` 
        });
      }
    } else {
      // SUPER_ADMIN briše kompaniju i sve njene korisnike (osim sopstvenog naloga)
      await User.deleteMany({
        company: company._id,
        _id: { $ne: req.user.id }
      });
    }

    deleteStoredImage(company.logo);
    deleteStoredImage(company.icon);
    removeCompanyUploadDirs(company.uploadSlug);

    await Company.findByIdAndDelete(req.params.id);

    await logAudit({
      req,
      action: 'COMPANY_DELETED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: {
        email: company.email,
        deletedTickets,
        deletedUsers: req.user.role === 'SUPER_ADMIN'
      }
    });

    res.status(200).json({
      success: true,
      message: deletedTickets > 0
        ? `Company deleted successfully, including ${deletedTickets} tickets`
        : 'Company deleted successfully',
      deletedTickets
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error deleting company', error: error.message });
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
          message: 'You can only view stats for your own company' 
        });
      }
    }
    
    const userCount = await User.countDocuments({ company: companyId });
    const activeUsers = await User.countDocuments({ company: companyId, status: 'ACTIVE' });
    const ticketCount = await countCompanyTickets(companyId);
    
    res.status(200).json({
      success: true,
      data: {
        totalUsers: userCount,
        activeUsers,
        inactiveUsers: userCount - activeUsers,
        ticketCount
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching stats', error: error.message });
  }
};

export const updateCompanyLogo = async (req: any, res: Response) => {
  try {
    const companyId = req.params.id;
    const { image } = req.body;

    if (!image) {
      return res.status(400).json({ message: 'Image was not provided' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, companyId)) {
      return res.status(403).json({ message: "You do not have permission to change this company's logo" });
    }

    const slug = await provisionCompanyUploads(company);
    const logoPath = saveCompanyImage(slug, 'logo', String(company._id), image);
    deleteStoredImage(company.logo);
    company.logo = logoPath;
    await company.save();

    res.status(200).json({
      success: true,
      data: { logo: company.logo },
      message: 'Company logo updated successfully'
    });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Error uploading logo' });
  }
};

export const removeCompanyLogo = async (req: any, res: Response) => {
  try {
    const companyId = req.params.id;
    const company = await Company.findById(companyId);

    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, companyId)) {
      return res.status(403).json({ message: "You do not have permission to remove this company's logo" });
    }

    deleteStoredImage(company.logo);
    company.logo = undefined;
    await company.save();

    res.status(200).json({
      success: true,
      message: 'Company logo removed'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error removing logo', error: error.message });
  }
};

export const updateCompanyIcon = async (req: any, res: Response) => {
  try {
    const companyId = req.params.id;
    const { image } = req.body;

    if (!image) {
      return res.status(400).json({ message: 'Image was not provided' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, companyId)) {
      return res.status(403).json({ message: "You do not have permission to change this company's icon" });
    }

    const slug = await provisionCompanyUploads(company);
    const iconPath = saveCompanyImage(slug, 'icon', String(company._id), image);
    deleteStoredImage(company.icon);
    company.icon = iconPath;
    await company.save();

    res.status(200).json({
      success: true,
      data: { icon: company.icon },
      message: 'Company icon updated successfully'
    });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Error uploading icon' });
  }
};

export const removeCompanyIcon = async (req: any, res: Response) => {
  try {
    const companyId = req.params.id;
    const company = await Company.findById(companyId);

    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, companyId)) {
      return res.status(403).json({ message: "You do not have permission to remove this company's icon" });
    }

    deleteStoredImage(company.icon);
    company.icon = undefined;
    await company.save();

    res.status(200).json({
      success: true,
      message: 'Company icon removed'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error removing icon', error: error.message });
  }
};

export const exportCompanyTickets = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, String(company._id)) && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'You do not have permission to export tickets for this company' });
    }

    const payload = await buildCompanyTicketExport({
      _id: company._id,
      name: company.name,
      email: company.email
    });

    await logAudit({
      req,
      action: 'TICKETS_EXPORTED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: { ticketCount: payload.tickets.length }
    });

    res.status(200).json({
      success: true,
      data: payload
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error exporting tickets', error: error.message });
  }
};

export const importCompanyTicketsHandler = async (req: any, res: Response) => {
  try {
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    if (!canManageCompany(req, String(company._id)) && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'You do not have permission to import tickets for this company' });
    }

    const result = await importCompanyTickets({
      companyId: String(company._id),
      actorId: String(req.user.id || req.user._id),
      payload: req.body
    });

    await logAudit({
      req,
      action: 'TICKETS_IMPORTED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: result
    });

    res.status(200).json({
      success: true,
      data: result,
      message: `Imported ${result.imported} tickets`
    });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Error importing tickets' });
  }
};

export const getCompanyProjectStats = async (req: any, res: Response) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    const stats = await countCompanyProjectData(String(company._id));
    res.status(200).json({ success: true, data: stats });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading project stats' });
  }
};

export const exportCompanyProjects = async (req: any, res: Response) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const payload = await buildCompanyProjectExport({
      _id: company._id,
      name: company.name,
      email: company.email,
      uploadSlug: company.uploadSlug
    });

    await logAudit({
      req,
      action: 'PROJECTS_EXPORTED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: {
        projectCount: payload.projects.length,
        taskCount: payload.projects.reduce((sum, project) => sum + (project.tasks?.length || 0), 0)
      }
    });

    res.status(200).json({ success: true, data: payload });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error exporting projects' });
  }
};

export const importCompanyProjectsHandler = async (req: any, res: Response) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const result = await importCompanyProjects({
      company,
      actorId: String(req.user.id || req.user._id),
      payload: req.body
    });

    if (result.imported > 0 && !company.isOwner) {
      company.modules = {
        ...(company.toObject().modules || {}),
        projects: true,
        projectsHidden: false
      };
      company.markModified('modules');
      await company.save();
    }

    await logAudit({
      req,
      action: 'PROJECTS_IMPORTED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: result
    });

    res.status(200).json({
      success: true,
      data: result,
      message: `Imported ${result.imported} projects`
    });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Error importing projects' });
  }
};

export const deleteCompanyProjects = async (req: any, res: Response) => {
  try {
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const company = await Company.findById(req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    if (company.isOwner) {
      return res.status(400).json({ message: 'Projects for the system company cannot be bulk-deleted this way' });
    }

    const result = await deleteCompanyProjectData(company);
    const disableModule = req.body?.disableModule !== false;
    if (disableModule && !company.isOwner) {
      company.modules = {
        ...(company.toObject().modules || {}),
        projects: false,
        projectsHidden: true
      };
      company.markModified('modules');
      await company.save();
    }

    await logAudit({
      req,
      action: 'PROJECTS_DELETED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: { ...result, disableModule }
    });

    res.status(200).json({
      success: true,
      data: result,
      message: `Deleted ${result.projectCount} projects, ${result.taskCount} tasks, and ${result.fileCount} files`
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting projects' });
  }
};
