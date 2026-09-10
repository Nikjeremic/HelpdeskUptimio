import express from 'express';
import { 
  getCompanies, 
  getCompany, 
  createCompany, 
  updateCompany, 
  deleteCompany, 
  getCompanyStats,
  updateCompanyLogo,
  removeCompanyLogo,
  updateCompanyIcon,
  removeCompanyIcon,
  exportCompanyTickets,
  importCompanyTicketsHandler,
  getCompanyProjectStats,
  exportCompanyProjects,
  importCompanyProjectsHandler,
  deleteCompanyProjects
} from '../controllers/companyController';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';

const router = express.Router();

// All routes are protected
router.use(protect);

// Get all companies (CLIENT_ADMIN vidi samo svoju, SUPER_ADMIN vidi sve)
router.get('/', authorize(UserRole.CLIENT_ADMIN, UserRole.AGENT, UserRole.SUPER_ADMIN), getCompanies);

// Get single company (only super admins)
router.get('/:id', authorize(UserRole.SUPER_ADMIN), getCompany);

// Create new company (only super admins)
router.post('/', authorize(UserRole.SUPER_ADMIN), createCompany);

// Update company (only super admins)
router.put('/:id', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), updateCompany);

// Company logo (super admin or client admin for own company)
router.put('/:id/logo', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), updateCompanyLogo);
router.delete('/:id/logo', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), removeCompanyLogo);
router.put('/:id/icon', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), updateCompanyIcon);
router.delete('/:id/icon', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), removeCompanyIcon);

router.get('/:id/tickets/export', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), exportCompanyTickets);
router.post('/:id/tickets/import', authorize(UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN), importCompanyTicketsHandler);
router.get('/:id/projects/stats', authorize(UserRole.SUPER_ADMIN), getCompanyProjectStats);
router.get('/:id/projects/export', authorize(UserRole.SUPER_ADMIN), exportCompanyProjects);
router.post('/:id/projects/import', authorize(UserRole.SUPER_ADMIN), importCompanyProjectsHandler);
router.delete('/:id/projects', authorize(UserRole.SUPER_ADMIN), deleteCompanyProjects);

// Delete company (only super admins)
router.delete('/:id', authorize(UserRole.SUPER_ADMIN), deleteCompany);

// Get company statistics (only super admins)
router.get('/:id/stats', authorize(UserRole.SUPER_ADMIN), getCompanyStats);

export default router;
