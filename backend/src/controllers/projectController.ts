import { Response } from 'express';
import mongoose from 'mongoose';
import Project from '../models/Project';
import ProjectTask from '../models/ProjectTask';
import Company from '../models/Company';
import User from '../models/User';
import { UserRole, UserStatus } from '../types';
import { idOf } from '../utils/ticketAccess';
import {
  PROJECT_USER_FIELDS,
  canCreateProject,
  canEditProjectDetails,
  canArchiveOrDeleteProject,
  canManageProject,
  canUseProjectsModule,
  canViewProject,
  userCompanyId,
  agentSeesProjectCompany,
  PROJECTS_TRIAL_DAYS,
  hasUsedProjectsTrial,
  isProjectsFullyUnlocked,
  unlockedProjectsCompanyFilter
} from '../utils/projectAuth';
import { logAudit } from '../utils/auditLogger';
import { completionStatsByProjectId } from '../utils/projectTaskCompletion';
import {
  loadActivityByProjectIds,
  projectHasUnreadActivity,
  serializeActivity,
  acknowledgeProject
} from '../utils/projectActivity';
import { sendProjectEventEmail } from '../utils/projectEmail';
import { safeRemoveProjectFile } from '../utils/projectUploads';

const populateProject = (query: any) =>
  query
    .populate('createdBy', PROJECT_USER_FIELDS)
    .populate('members', PROJECT_USER_FIELDS)
    .populate('company', 'name modules isOwner')
    .populate('dateChangeHistory.changedBy', PROJECT_USER_FIELDS);

const resolveListCompanyId = (req: any): string => {
  if (req.user.role === UserRole.SUPER_ADMIN) {
    return String(req.query.companyId || req.body?.company || '');
  }
  if (req.user.role === UserRole.AGENT) {
    const requested = String(req.query.companyId || req.body?.company || '');
    if (requested && agentSeesProjectCompany(req.user, requested)) {
      return requested;
    }
    return userCompanyId(req.user);
  }
  return userCompanyId(req.user);
};

const loadCompanyOrFail = async (req: any, res: Response, companyId: string) => {
  if (!companyId || !mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ message: 'Company is required' });
    return null;
  }
  const company = await Company.findById(companyId);
  if (!company) {
    res.status(404).json({ message: 'Company not found' });
    return null;
  }
  if (!canUseProjectsModule(req.user, company)) {
    res.status(403).json({ message: 'Projects module is not enabled for this company' });
    return null;
  }
  return company;
};

export const loadProjectContext = async (req: any, res: Response, projectId: string) => {
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    res.status(400).json({ message: 'Invalid project id' });
    return null;
  }
  const project = await Project.findById(projectId);
  if (!project) {
    res.status(404).json({ message: 'Project not found' });
    return null;
  }
  const company = await Company.findById(project.company);
  if (!company || !canUseProjectsModule(req.user, company)) {
    res.status(403).json({ message: 'Projects module is not enabled for this company' });
    return null;
  }
  if (!canViewProject(project, req.user)) {
    res.status(403).json({ message: 'You do not have access to this project' });
    return null;
  }
  return { project, company };
};

const eligibleCompanyUsers = async (companyId: string) => {
  const companyUsers = await User.find({
    company: companyId,
    status: UserStatus.ACTIVE,
    role: { $in: [UserRole.CLIENT_ADMIN, UserRole.END_USER] }
  }).select(PROJECT_USER_FIELDS);

  const agents = await User.find({
    role: UserRole.AGENT,
    status: UserStatus.ACTIVE
  }).select(`${PROJECT_USER_FIELDS} allowedCompanies canViewAllCompanies company`);

  const visibleAgents = agents.filter((agent) => agentSeesProjectCompany(agent, companyId));
  return [...companyUsers, ...visibleAgents];
};

const filterValidMemberIds = async (companyId: string, memberIds: string[]) => {
  const users = await eligibleCompanyUsers(companyId);
  const allowed = new Set(users.map((user) => String(user._id)));
  return (memberIds || []).map((id) => String(id)).filter((id) => allowed.has(id));
};

export const listProjects = async (req: any, res: Response) => {
  try {
    const companyId = resolveListCompanyId(req);
    const company = await loadCompanyOrFail(req, res, companyId);
    if (!company) return;

    const query: any = { company: company._id };
    if (req.query.includeArchived !== 'true') {
      query.status = 'active';
    }

    let projects = await populateProject(Project.find(query).sort({ updatedAt: -1 }));
    if (req.user.role !== UserRole.SUPER_ADMIN) {
      projects = projects.filter((project: any) => canViewProject(project, req.user));
    }

    const projectIds = projects.map((project: any) => project._id);
    const taskRows = projectIds.length
      ? await ProjectTask.find({ project: { $in: projectIds } })
          .select('project status updatedAt lastUpdatedBy comments')
          .lean()
      : [];
    const completionByProjectId = completionStatsByProjectId(projects, taskRows);
    const activityByProjectId = await loadActivityByProjectIds(req.user._id, projectIds);

    const tasksByProjectId: Record<string, any[]> = {};
    for (const row of taskRows) {
      const pid = row.project?.toString?.() || String(row.project);
      if (!tasksByProjectId[pid]) tasksByProjectId[pid] = [];
      tasksByProjectId[pid].push(row);
    }

    const payload = projects.map((proj: any) => {
      const pid = proj._id.toString();
      const stats = completionByProjectId[pid] || { total: 0, completed: 0, percent: 0 };
      const object = proj.toObject();
      object.taskCompletion = stats;
      object.hasUnreadActivity = projectHasUnreadActivity(
        tasksByProjectId[pid] || [],
        req.user._id,
        activityByProjectId.get(pid)
      );
      object.userActivity = serializeActivity(activityByProjectId.get(pid));
      return object;
    });

    res.json({ success: true, data: payload });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading projects' });
  }
};

export const listUnlockedCompanies = async (req: any, res: Response) => {
  try {
    if (req.user.role !== UserRole.SUPER_ADMIN && req.user.role !== UserRole.AGENT) {
      return res.status(403).json({ message: 'Only staff can list unlocked companies' });
    }
    let companies = await Company.find(unlockedProjectsCompanyFilter())
      .select('name type status modules isOwner')
      .sort({ name: 1 });

    await Promise.all(
      companies
        .filter((company) => company.isOwner && !company.modules?.projects)
        .map(async (company) => {
          company.modules = { ...(company.toObject().modules || {}), projects: true };
          await company.save();
        })
    );

    if (req.user.role === UserRole.AGENT) {
      companies = companies.filter((company) => agentSeesProjectCompany(req.user, String(company._id)));
    }
    res.json({ success: true, data: companies });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading companies' });
  }
};

export const listEligibleCompanyUsers = async (req: any, res: Response) => {
  try {
    const companyId = resolveListCompanyId(req);
    const company = await loadCompanyOrFail(req, res, companyId);
    if (!company) return;
    if (!canCreateProject(req.user, company)) {
      return res.status(403).json({ message: 'You do not have permission to list project members' });
    }
    const users = await eligibleCompanyUsers(String(company._id));
    res.json({ success: true, data: users });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading users' });
  }
};

export const startProjectsDemo = async (req: any, res: Response) => {
  try {
    if (req.user.role !== UserRole.CLIENT_ADMIN) {
      return res.status(403).json({ message: 'Only a client admin can start the Projects demo' });
    }

    const company = await Company.findById(req.user.company);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    if (isProjectsFullyUnlocked(company)) {
      return res.status(400).json({ message: 'Projects is already enabled for this company' });
    }
    if (hasUsedProjectsTrial(company)) {
      return res.status(400).json({ message: 'The Projects demo was already used for this company' });
    }

    const startedAt = new Date();
    const endsAt = new Date(startedAt.getTime() + PROJECTS_TRIAL_DAYS * 24 * 60 * 60 * 1000);
    company.modules = {
      ...(company.toObject().modules || {}),
      projects: false,
      projectsHidden: false,
      projectsTrialStartedAt: startedAt,
      projectsTrialEndsAt: endsAt,
      projectsTrialStartedBy: req.user._id
    };
    company.markModified('modules');
    await company.save();

    await logAudit({
      req,
      action: 'PROJECTS_TRIAL_STARTED',
      resourceType: 'COMPANY',
      resourceId: String(company._id),
      resourceLabel: company.name,
      metadata: { startedAt, endsAt, days: PROJECTS_TRIAL_DAYS }
    });

    res.json({
      success: true,
      data: {
        company,
        startedAt,
        endsAt
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Could not start the Projects demo' });
  }
};

export const hideProjectsModule = async (req: any, res: Response) => {
  try {
    if (req.user.role !== UserRole.CLIENT_ADMIN) {
      return res.status(403).json({ message: 'Only a client admin can hide Projects' });
    }

    const company = await Company.findById(req.user.company);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    if (isProjectsFullyUnlocked(company)) {
      return res.status(400).json({ message: 'Projects is already enabled for this company' });
    }

    company.modules = {
      ...(company.toObject().modules || {}),
      projectsHidden: true
    };
    company.markModified('modules');
    await company.save();

    res.json({ success: true, data: { company } });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Could not hide Projects' });
  }
};

export const createProject = async (req: any, res: Response) => {
  try {
    const companyId = resolveListCompanyId(req);
    const company = await loadCompanyOrFail(req, res, companyId);
    if (!company) return;
    if (!canCreateProject(req.user, company)) {
      return res.status(403).json({ message: 'You do not have permission to create projects' });
    }

    const { name, description, members, startDate, endDate } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Project name is required' });
    }

    const validMemberIds = await filterValidMemberIds(String(company._id), members || []);
    const creatorId = String(req.user._id);
    const memberIds = validMemberIds.includes(creatorId) ? validMemberIds : [creatorId, ...validMemberIds];
    const project = await Project.create({
      name: String(name).trim(),
      description: description || '',
      company: company._id,
      createdBy: req.user._id,
      members: memberIds,
      startDate: startDate || null,
      endDate: endDate || null
    });

    const created = await populateProject(Project.findById(project._id));
    sendProjectEventEmail({ project: created, actor: req.user, type: 'created' }).catch(() => undefined);
    res.status(201).json({ success: true, data: created });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error creating project' });
  }
};

export const getProject = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const project = await populateProject(Project.findById(ctx.project._id));
    res.json({ success: true, data: project });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading project' });
  }
};

export const listProjectUsers = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const users = await eligibleCompanyUsers(String(ctx.company._id));
    res.json({ success: true, data: users });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading users' });
  }
};

export const updateProject = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canEditProjectDetails(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator can update project details' });
    }

    const updates: any = { ...req.body };
    delete updates.startDate;
    delete updates.endDate;
    delete updates.dateChangeReason;
    delete updates.company;
    delete updates.createdBy;
    delete updates.columns;
    if (updates.name) updates.name = String(updates.name).trim();
    if (Array.isArray(updates.members)) {
      updates.members = await filterValidMemberIds(String(ctx.company._id), updates.members);
      const creatorId = idOf(ctx.project.createdBy);
      if (creatorId && !updates.members.includes(creatorId)) {
        updates.members = [creatorId, ...updates.members];
      }
    }

    const project = await populateProject(
      Project.findByIdAndUpdate(ctx.project._id, updates, { new: true, runValidators: true })
    );
    res.json({ success: true, data: project });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating project' });
  }
};

export const updateProjectDates = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canEditProjectDetails(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator can change project dates' });
    }

    const { startDate, endDate, reason } = req.body;
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Reason for date change is required' });
    }

    const project = ctx.project;
    const newStart = startDate ? new Date(startDate) : null;
    const newEnd = endDate ? new Date(endDate) : null;
    const changes: any[] = [];

    const hasStartChanged =
      (project.startDate && (!newStart || project.startDate.getTime() !== newStart.getTime())) ||
      (!project.startDate && newStart);
    const hasEndChanged =
      (project.endDate && (!newEnd || project.endDate.getTime() !== newEnd.getTime())) ||
      (!project.endDate && newEnd);

    if (hasStartChanged) {
      if (project.startDate && newStart) {
        changes.push({
          field: 'startDate',
          oldValue: project.startDate,
          newValue: newStart,
          reason: String(reason).trim(),
          changedBy: req.user._id
        });
      }
      project.startDate = newStart;
    }
    if (hasEndChanged) {
      if (project.endDate && newEnd) {
        changes.push({
          field: 'endDate',
          oldValue: project.endDate,
          newValue: newEnd,
          reason: String(reason).trim(),
          changedBy: req.user._id
        });
      }
      project.endDate = newEnd;
    }
    if (changes.length === 0 && !hasStartChanged && !hasEndChanged) {
      return res.status(400).json({ message: 'No date changes to save' });
    }

    project.dateChangeHistory = project.dateChangeHistory || [];
    project.dateChangeHistory.push(...changes);
    await project.save();

    const updated = await populateProject(Project.findById(project._id));
    res.json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating dates' });
  }
};

export const addProjectMember = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canEditProjectDetails(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator can add members' });
    }
    const { userId } = req.body;
    const valid = await filterValidMemberIds(String(ctx.company._id), [userId]);
    if (!valid.length) {
      return res.status(400).json({ message: 'User must belong to this company' });
    }
    if (ctx.project.members.some((member: any) => idOf(member) === valid[0])) {
      return res.status(400).json({ message: 'User is already a member of the project' });
    }
    ctx.project.members.push(valid[0] as any);
    await ctx.project.save();
    const updated = await populateProject(Project.findById(ctx.project._id));
    sendProjectEventEmail({ project: updated, actor: req.user, type: 'member-added' }).catch(() => undefined);
    res.status(201).json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error adding member' });
  }
};

export const removeProjectMember = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canEditProjectDetails(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator can remove members' });
    }
    if (idOf(ctx.project.createdBy) === String(req.params.userId)) {
      return res.status(400).json({ message: 'The project creator cannot be removed' });
    }
    ctx.project.members = ctx.project.members.filter((member: any) => idOf(member) !== String(req.params.userId));
    await ctx.project.save();
    const updated = await populateProject(Project.findById(ctx.project._id));
    sendProjectEventEmail({ project: updated, actor: req.user, type: 'member-removed' }).catch(() => undefined);
    res.json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error removing member' });
  }
};

export const setFinishedColumn = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canManageProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only a company admin can change columns' });
    }
    const { columnId } = req.body;
    const columnExists = ctx.project.columns.some((column: any) => column.id === columnId);
    if (columnId && !columnExists) {
      return res.status(400).json({ message: 'Column not found in project' });
    }
    ctx.project.finishedColumnId = columnId || null;
    await ctx.project.save();
    const updated = await populateProject(Project.findById(ctx.project._id));
    res.json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating finished column' });
  }
};

export const addProjectColumn = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canManageProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only a company admin can add columns' });
    }
    const { title, color, setAsFinished } = req.body;
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Column title is required' });
    }
    const columnId = `${String(title).toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
    const newColumn = {
      id: columnId,
      title: String(title).trim(),
      color: color || '#9CA3AF',
      order: ctx.project.columns.length
    };
    ctx.project.columns.push(newColumn as any);
    if (setAsFinished === true) ctx.project.finishedColumnId = columnId;
    await ctx.project.save();
    res.status(201).json({ success: true, data: newColumn });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error adding column' });
  }
};

export const reorderProjectColumns = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canManageProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only a company admin can reorder columns' });
    }
    const { columnIds } = req.body;
    if (!Array.isArray(columnIds) || columnIds.length === 0) {
      return res.status(400).json({ message: 'columnIds array is required' });
    }
    const existingIds = new Set(ctx.project.columns.map((column: any) => column.id));
    const validIds = columnIds.filter((id: string) => existingIds.has(id));
    if (validIds.length !== ctx.project.columns.length) {
      return res.status(400).json({ message: 'Invalid column IDs or missing columns' });
    }
    const orderMap = Object.fromEntries(validIds.map((id: string, index: number) => [id, index]));
    ctx.project.columns.forEach((column: any) => {
      column.order = orderMap[column.id];
    });
    ctx.project.columns.sort((a: any, b: any) => a.order - b.order);
    await ctx.project.save();
    const updated = await populateProject(Project.findById(ctx.project._id));
    res.json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error reordering columns' });
  }
};

export const deleteProjectColumn = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canManageProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only a company admin can delete columns' });
    }
    if (ctx.project.columns.length <= 1) {
      return res.status(400).json({ message: 'Cannot delete the last stage' });
    }
    const tasksInColumn = await ProjectTask.countDocuments({
      project: ctx.project._id,
      status: req.params.columnId
    });
    if (tasksInColumn > 0) {
      return res.status(400).json({ message: 'Cannot delete column with tasks. Please move or delete tasks first.' });
    }
    ctx.project.columns = ctx.project.columns.filter((column: any) => column.id !== req.params.columnId) as any;
    if (ctx.project.finishedColumnId === req.params.columnId) {
      ctx.project.finishedColumnId = null;
    }
    await ctx.project.save();
    res.json({ success: true, message: 'Column deleted' });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting column' });
  }
};

export const archiveProject = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canArchiveOrDeleteProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator or a super admin can archive this project' });
    }
    ctx.project.status = req.body.archived ? 'archived' : 'active';
    await ctx.project.save();
    const updated = await populateProject(Project.findById(ctx.project._id));
    sendProjectEventEmail({
      project: updated,
      actor: req.user,
      type: req.body.archived ? 'archived' : 'unarchived'
    }).catch(() => undefined);
    res.json({ success: true, data: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error archiving project' });
  }
};

export const deleteProject = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    if (!canArchiveOrDeleteProject(ctx.project, req.user)) {
      return res.status(403).json({ message: 'Only the project creator or a super admin can delete this project' });
    }
    if (ctx.project.status !== 'archived') {
      return res.status(400).json({
        message: 'Only archived projects can be permanently deleted. Please archive the project first.'
      });
    }
    const tasks = await ProjectTask.find({ project: ctx.project._id }).select('attachments comments').lean();
    const slug = ctx.company.uploadSlug;
    if (slug) {
      tasks.forEach((task: any) => {
        (task.attachments || []).forEach((file: any) => safeRemoveProjectFile(slug, file.storedFilename));
        (task.comments || []).forEach((comment: any) => {
          (comment.attachments || []).forEach((file: any) => safeRemoveProjectFile(slug, file.storedFilename));
        });
      });
    }
    await ProjectTask.deleteMany({ project: ctx.project._id });
    await Project.findByIdAndDelete(ctx.project._id);
    res.json({ success: true, message: 'Project permanently deleted' });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting project' });
  }
};

export const getProjectActivity = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const activity = await (await import('../models/ProjectActivity')).default.findOne({
      user: req.user._id,
      project: ctx.project._id
    });
    res.json({ success: true, data: serializeActivity(activity) });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading activity' });
  }
};

export const acknowledgeProjectActivity = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const activity = await acknowledgeProject(req.user._id, ctx.project._id);
    res.json({ success: true, data: serializeActivity(activity) });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error acknowledging activity' });
  }
};
