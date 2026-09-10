import { UserRole } from '../types';
import { agentSeesCompany, idOf } from './ticketAccess';
import Company from '../models/Company';

export const PROJECT_USER_FIELDS = 'firstName lastName email avatar role';

export const userDisplayName = (user: any): string => {
  if (!user) return 'Someone';
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  return name || user.email || 'Someone';
};

export const isSuperAdmin = (user: any): boolean => user?.role === UserRole.SUPER_ADMIN;

export const isClientAdmin = (user: any): boolean => user?.role === UserRole.CLIENT_ADMIN;

export const companyIdOf = (value: any): string => idOf(value);

export const userCompanyId = (user: any): string => idOf(user?.company);

export const PROJECTS_TRIAL_DAYS = 7;

const asDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

export const isProjectsFullyUnlocked = (company: any): boolean =>
  Boolean(company?.isOwner || company?.modules?.projects);

export const isProjectsTrialActive = (company: any): boolean => {
  if (!company || isProjectsFullyUnlocked(company)) return false;
  const endsAt = asDate(company?.modules?.projectsTrialEndsAt);
  return Boolean(endsAt && endsAt.getTime() > Date.now());
};

export const hasUsedProjectsTrial = (company: any): boolean =>
  Boolean(company?.modules?.projectsTrialStartedAt);

export const companyHasProjectsModule = (company: any): boolean =>
  isProjectsFullyUnlocked(company) || isProjectsTrialActive(company);

export const unlockedProjectsCompanyFilter = () => ({
  $or: [
    { isOwner: true },
    { 'modules.projects': true },
    { 'modules.projectsTrialEndsAt': { $gt: new Date() } }
  ]
});

export const agentSeesProjectCompany = (user: any, companyId: string): boolean => {
  if (!companyId || !user) return false;
  if (userCompanyId(user) === String(companyId)) return true;
  return agentSeesCompany(user, companyId);
};

export const canUseProjectsModule = (user: any, company?: any): boolean => {
  if (!user) return false;
  if (user.role === UserRole.SUPER_ADMIN) {
    return company ? companyHasProjectsModule(company) : true;
  }
  if (user.role === UserRole.AGENT) {
    if (!company) return true;
    return companyHasProjectsModule(company) && agentSeesProjectCompany(user, companyIdOf(company));
  }
  if (user.role !== UserRole.CLIENT_ADMIN && user.role !== UserRole.END_USER) {
    return false;
  }
  if (company && userCompanyId(user) !== companyIdOf(company)) {
    return false;
  }
  return companyHasProjectsModule(company);
};

export const loadCompanyForProjects = async (companyId: string) => {
  if (!companyId) return null;
  return Company.findById(companyId);
};

export const getProjectCreatorId = (project: any): string => idOf(project?.createdBy);

export const isProjectCreator = (project: any, user: any): boolean =>
  Boolean(project && user && getProjectCreatorId(project) === idOf(user._id));

export const userIsProjectMember = (project: any, userId: string): boolean => {
  return (project.members || []).some((member: any) => idOf(member) === userId);
};

export const userIsOnProject = (project: any, user: any): boolean => {
  if (!project || !user) return false;
  const userId = idOf(user._id);
  return getProjectCreatorId(project) === userId || userIsProjectMember(project, userId);
};

export const canViewProject = (project: any, user: any): boolean => {
  if (!project || !user) return false;
  if (user.role === UserRole.SUPER_ADMIN) return true;
  const companyId = companyIdOf(project.company);
  if (user.role === UserRole.AGENT) {
    if (!agentSeesProjectCompany(user, companyId)) return false;
    return userIsOnProject(project, user);
  }
  if (userCompanyId(user) !== companyId) return false;
  return userIsOnProject(project, user);
};

export const canManageProject = (project: any, user: any): boolean => {
  if (!project || !user) return false;
  if (user.role === UserRole.SUPER_ADMIN) return true;
  if (user.role !== UserRole.CLIENT_ADMIN) return false;
  if (userCompanyId(user) !== companyIdOf(project.company)) return false;
  return userIsOnProject(project, user);
};

export const canEditProjectDetails = (project: any, user: any): boolean =>
  isProjectCreator(project, user);

export const canArchiveOrDeleteProject = (project: any, user: any): boolean =>
  isProjectCreator(project, user) || isSuperAdmin(user);

export const canCreateProject = (user: any, company: any): boolean => {
  if (!canUseProjectsModule(user, company)) return false;
  return user.role === UserRole.SUPER_ADMIN || user.role === UserRole.CLIENT_ADMIN;
};

export const isCompanyProjectUser = (candidate: any, companyId: string): boolean => {
  if (!candidate || (candidate.status && candidate.status !== 'ACTIVE')) {
    if (candidate?.status && candidate.status !== 'ACTIVE') return false;
  }
  if (candidate.role === UserRole.AGENT) {
    return agentSeesProjectCompany(candidate, companyId);
  }
  if (userCompanyId(candidate) !== String(companyId)) return false;
  return candidate.role === UserRole.CLIENT_ADMIN || candidate.role === UserRole.END_USER;
};
