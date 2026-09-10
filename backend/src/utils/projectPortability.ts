import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import User from '../models/User';
import Project from '../models/Project';
import ProjectTask from '../models/ProjectTask';
import ProjectActivity from '../models/ProjectActivity';
import Notification from '../models/Notification';
import { isCompanyProjectUser } from './projectAuth';
import { ensureCompanyHasUploadSlug } from './companyUploads';
import {
  getProjectUploadDir,
  projectAttachmentPath,
  safeRemoveProjectFile
} from './projectUploads';

const emailOf = (user: any): string => {
  const email = user?.email;
  return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : '';
};

const nameOf = (user: any): string => {
  const name = `${user?.firstName || ''} ${user?.lastName || ''}`.trim();
  return name || emailOf(user);
};

const person = (user: any) => ({
  email: emailOf(user),
  name: nameOf(user)
});

const encodeStoredFile = (slug: string | undefined, file: any) => {
  const meta = {
    originalName: file?.originalName || '',
    storedFilename: file?.storedFilename || '',
    mimeType: file?.mimeType || '',
    size: file?.size || 0,
    uploadedBy: person(file?.uploadedBy),
    createdAt: file?.createdAt || null,
    data: ''
  };
  if (!slug || !file?.storedFilename) {
    return meta;
  }
  const filePath = projectAttachmentPath(slug, file.storedFilename);
  if (fs.existsSync(filePath)) {
    meta.data = fs.readFileSync(filePath).toString('base64');
    if (!meta.size) {
      meta.size = fs.statSync(filePath).size;
    }
  }
  return meta;
};

const collectTaskFiles = (task: any): any[] => {
  const files = [...(task.attachments || [])];
  (task.comments || []).forEach((comment: any) => {
    (comment.attachments || []).forEach((file: any) => files.push(file));
  });
  return files;
};

export const countCompanyProjectData = async (companyId: string) => {
  const projects = await Project.find({ company: companyId }).select('_id').lean();
  const projectIds = projects.map((project) => project._id);
  const tasks = projectIds.length
    ? await ProjectTask.find({ project: { $in: projectIds } }).select('attachments comments.attachments').lean()
    : [];
  const fileCount = tasks.reduce((sum, task) => sum + collectTaskFiles(task).length, 0);
  return {
    projectCount: projects.length,
    taskCount: tasks.length,
    fileCount
  };
};

export const buildCompanyProjectExport = async (company: {
  _id: any;
  name: string;
  email: string;
  uploadSlug?: string;
}) => {
  const slug = company.uploadSlug;
  const projects = await Project.find({ company: company._id })
    .populate('createdBy', 'firstName lastName email')
    .populate('members', 'firstName lastName email')
    .populate('dateChangeHistory.changedBy', 'firstName lastName email')
    .sort({ createdAt: 1 })
    .lean();

  const projectIds = projects.map((project) => project._id);
  const tasks = projectIds.length
    ? await ProjectTask.find({ project: { $in: projectIds } })
        .populate('assignedTo', 'firstName lastName email')
        .populate('participants', 'firstName lastName email')
        .populate('createdBy', 'firstName lastName email')
        .populate('lastUpdatedBy', 'firstName lastName email')
        .populate('comments.createdBy', 'firstName lastName email')
        .populate('comments.versions.editedBy', 'firstName lastName email')
        .populate('attachments.uploadedBy', 'firstName lastName email')
        .populate('comments.attachments.uploadedBy', 'firstName lastName email')
        .sort({ createdAt: 1 })
        .lean()
    : [];

  const tasksByProject = new Map<string, any[]>();
  tasks.forEach((task) => {
    const key = String(task.project);
    const list = tasksByProject.get(key) || [];
    list.push(task);
    tasksByProject.set(key, list);
  });

  return {
    version: 1,
    kind: 'uptimio-projects',
    exportedAt: new Date().toISOString(),
    company: {
      name: company.name,
      email: company.email
    },
    projects: projects.map((project) => ({
      id: String(project._id),
      name: project.name,
      description: project.description || '',
      status: project.status,
      columns: project.columns || [],
      startDate: project.startDate || null,
      endDate: project.endDate || null,
      finishedColumnId: project.finishedColumnId || null,
      createdBy: person(project.createdBy),
      members: (project.members || []).map(person),
      dateChangeHistory: (project.dateChangeHistory || []).map((entry: any) => ({
        field: entry.field,
        oldValue: entry.oldValue,
        newValue: entry.newValue,
        reason: entry.reason,
        changedAt: entry.changedAt,
        changedBy: person(entry.changedBy)
      })),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      tasks: (tasksByProject.get(String(project._id)) || []).map((task) => ({
        id: String(task._id),
        title: task.title,
        description: task.description || '',
        status: task.status,
        priority: task.priority,
        dueDate: task.dueDate || null,
        order: task.order || 0,
        completionPercent: task.completionPercent || 0,
        dependsOn: (task.dependsOn || []).map((id: any) => String(id)),
        assignedTo: person(task.assignedTo),
        participants: (task.participants || []).map(person),
        createdBy: person(task.createdBy),
        lastUpdatedBy: person(task.lastUpdatedBy),
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        comments: (task.comments || []).map((comment: any) => ({
          text: comment.text,
          createdBy: person(comment.createdBy),
          createdAt: comment.createdAt,
          updatedAt: comment.updatedAt || null,
          versions: (comment.versions || []).map((version: any) => ({
            text: version.text,
            editedAt: version.editedAt,
            editedBy: person(version.editedBy)
          })),
          attachments: (comment.attachments || []).map((file: any) => encodeStoredFile(slug, file))
        })),
        attachments: (task.attachments || []).map((file: any) => encodeStoredFile(slug, file))
      }))
    }))
  };
};

export const deleteCompanyProjectData = async (company: {
  _id: any;
  uploadSlug?: string;
}): Promise<{ projectCount: number; taskCount: number; fileCount: number }> => {
  const projects = await Project.find({ company: company._id }).select('_id').lean();
  const projectIds = projects.map((project) => project._id);
  if (!projectIds.length) {
    if (company.uploadSlug) {
      const dir = getProjectUploadDir(company.uploadSlug);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    return { projectCount: 0, taskCount: 0, fileCount: 0 };
  }

  const tasks = await ProjectTask.find({ project: { $in: projectIds } })
    .select('_id attachments comments.attachments')
    .lean();
  const taskIds = tasks.map((task) => task._id);
  const files = tasks.flatMap((task) => collectTaskFiles(task));
  const slug = company.uploadSlug;

  if (slug) {
    files.forEach((file) => safeRemoveProjectFile(slug, file.storedFilename));
    const dir = getProjectUploadDir(slug);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  if (taskIds.length) {
    await Notification.deleteMany({
      $or: [
        { relatedProject: { $in: projectIds } },
        { relatedTask: { $in: taskIds } }
      ]
    });
  } else {
    await Notification.deleteMany({ relatedProject: { $in: projectIds } });
  }

  await ProjectActivity.deleteMany({ project: { $in: projectIds } });
  await ProjectTask.deleteMany({ project: { $in: projectIds } });
  await Project.deleteMany({ _id: { $in: projectIds } });

  return {
    projectCount: projectIds.length,
    taskCount: taskIds.length,
    fileCount: files.length
  };
};

const MAX_IMPORT_PROJECTS = 200;
const MAX_IMPORT_TASKS = 8000;

const personEmail = (value: any): string => {
  if (typeof value === 'string') return value.trim().toLowerCase();
  return emailOf(value);
};

const asDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const sanitizeColumns = (raw: any) => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  return raw.slice(0, 30).map((column: any, index: number) => ({
    id: String(column?.id || `stage-${index + 1}`).trim().slice(0, 80) || `stage-${index + 1}`,
    title: String(column?.title || `Stage ${index + 1}`).trim().slice(0, 80) || `Stage ${index + 1}`,
    color: String(column?.color || '#9CA3AF').trim().slice(0, 20),
    order: Number.isFinite(Number(column?.order)) ? Number(column.order) : index
  }));
};

const restoreAttachment = (
  slug: string,
  actorId: string,
  file: any,
  resolveUser: (email: string) => any
) => {
  const originalName = String(file?.originalName || 'file').trim().slice(0, 200) || 'file';
  const data = typeof file?.data === 'string' ? file.data.trim() : '';
  if (!data) {
    return null;
  }
  let buffer: Buffer;
  try {
    buffer = Buffer.from(data, 'base64');
  } catch {
    return null;
  }
  if (!buffer.length) {
    return null;
  }
  const ext = path.extname(originalName || file?.storedFilename || '').slice(0, 12);
  const storedFilename = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(projectAttachmentPath(slug, storedFilename), buffer);
  const uploadedBy = resolveUser(personEmail(file?.uploadedBy))?._id || actorId;
  return {
    originalName,
    storedFilename,
    mimeType: String(file?.mimeType || '').slice(0, 120),
    size: buffer.length,
    uploadedBy,
    createdAt: asDate(file?.createdAt) || new Date()
  };
};

export const importCompanyProjects = async (params: {
  company: { _id: any; uploadSlug?: string };
  actorId: string;
  payload: any;
}): Promise<{ imported: number; skipped: number; tasksImported: number; filesImported: number }> => {
  const projects = Array.isArray(params.payload?.projects) ? params.payload.projects : null;
  if (!projects) {
    throw new Error('Invalid import file. Expected a JSON export with a projects array.');
  }
  if (params.payload?.kind && params.payload.kind !== 'uptimio-projects') {
    throw new Error('This file is not an Uptimio projects export.');
  }
  if (projects.length > MAX_IMPORT_PROJECTS) {
    throw new Error(`Import is limited to ${MAX_IMPORT_PROJECTS} projects per file`);
  }

  const totalTasks = projects.reduce(
    (sum: number, project: any) => sum + (Array.isArray(project?.tasks) ? project.tasks.length : 0),
    0
  );
  if (totalTasks > MAX_IMPORT_TASKS) {
    throw new Error(`Import is limited to ${MAX_IMPORT_TASKS} tasks per file`);
  }

  const slug = await ensureCompanyHasUploadSlug(params.company as any);
  const dir = getProjectUploadDir(slug);
  fs.mkdirSync(dir, { recursive: true });

  const users = await User.find().select('email firstName lastName company role status allowedCompanies canViewAllCompanies');
  const usersByEmail = new Map<string, any>();
  users.forEach((user) => {
    const email = emailOf(user);
    if (email && !usersByEmail.has(email)) {
      usersByEmail.set(email, user);
    }
  });
  const resolveUser = (email: string) => (email ? usersByEmail.get(email) : undefined);
  const companyId = String(params.company._id);
  const resolveMemberId = (value: any): string | null => {
    const user = resolveUser(personEmail(value));
    if (!user || !isCompanyProjectUser(user, companyId)) {
      return null;
    }
    return String(user._id);
  };

  let imported = 0;
  let skipped = 0;
  let tasksImported = 0;
  let filesImported = 0;

  for (const raw of projects) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    if (!name) {
      skipped += 1;
      continue;
    }

    const creator = resolveUser(personEmail(raw.createdBy)) || { _id: params.actorId };
    const memberIds = new Set<string>([String(creator._id)]);
    (Array.isArray(raw.members) ? raw.members : []).forEach((member: any) => {
      const id = resolveMemberId(member);
      if (id) memberIds.add(id);
    });

    const columns = sanitizeColumns(raw.columns);
    const columnIds = new Set((columns || []).map((column) => column.id));
    const finishedColumnId =
      typeof raw.finishedColumnId === 'string' && columnIds.has(raw.finishedColumnId)
        ? raw.finishedColumnId
        : null;

    const project = await Project.create({
      name: name.slice(0, 160),
      description: typeof raw.description === 'string' ? raw.description : '',
      company: params.company._id,
      createdBy: creator._id,
      members: Array.from(memberIds),
      ...(columns ? { columns } : {}),
      startDate: asDate(raw.startDate),
      endDate: asDate(raw.endDate),
      finishedColumnId,
      status: raw.status === 'archived' ? 'archived' : 'active',
      dateChangeHistory: (Array.isArray(raw.dateChangeHistory) ? raw.dateChangeHistory : [])
        .filter((entry: any) => entry?.field === 'startDate' || entry?.field === 'endDate')
        .slice(0, 50)
        .map((entry: any) => ({
          field: entry.field,
          oldValue: asDate(entry.oldValue) || new Date(),
          newValue: asDate(entry.newValue) || new Date(),
          reason: String(entry.reason || 'Imported').slice(0, 300),
          changedBy: resolveUser(personEmail(entry.changedBy))?._id || creator._id,
          changedAt: asDate(entry.changedAt) || new Date()
        }))
    });

    const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : [];
    const createdTasks: Array<{ oldId: string; id: any }> = [];

    for (const rawTask of rawTasks) {
      const title = typeof rawTask?.title === 'string' ? rawTask.title.trim() : '';
      if (!title) {
        continue;
      }
      const taskCreator = resolveUser(personEmail(rawTask.createdBy)) || creator;
      const assigned = resolveUser(personEmail(rawTask.assignedTo));
      const participants = (Array.isArray(rawTask.participants) ? rawTask.participants : [])
        .map((item: any) => resolveMemberId(item))
        .filter(Boolean) as string[];
      const attachments = (Array.isArray(rawTask.attachments) ? rawTask.attachments : [])
        .map((file: any) => restoreAttachment(slug, params.actorId, file, resolveUser))
        .filter(Boolean) as any[];
      filesImported += attachments.length;

      const comments = (Array.isArray(rawTask.comments) ? rawTask.comments : [])
        .map((comment: any) => {
          const text = typeof comment?.text === 'string' ? comment.text.trim() : '';
          if (!text) return null;
          const commentFiles = (Array.isArray(comment.attachments) ? comment.attachments : [])
            .map((file: any) => restoreAttachment(slug, params.actorId, file, resolveUser))
            .filter(Boolean) as any[];
          filesImported += commentFiles.length;
          return {
            text,
            createdBy: resolveUser(personEmail(comment.createdBy))?._id || taskCreator._id,
            createdAt: asDate(comment.createdAt) || new Date(),
            updatedAt: asDate(comment.updatedAt),
            versions: (Array.isArray(comment.versions) ? comment.versions : [])
              .filter((version: any) => typeof version?.text === 'string' && version.text.trim())
              .slice(0, 20)
              .map((version: any) => ({
                text: version.text,
                editedAt: asDate(version.editedAt) || new Date(),
                editedBy: resolveUser(personEmail(version.editedBy))?._id || taskCreator._id
              })),
            attachments: commentFiles
          };
        })
        .filter(Boolean);

      const priority = ['low', 'medium', 'high'].includes(rawTask.priority) ? rawTask.priority : 'medium';
      const percent = Number(rawTask.completionPercent);
      const task = await ProjectTask.create({
        title: title.slice(0, 200),
        description: typeof rawTask.description === 'string' ? rawTask.description : '',
        status: typeof rawTask.status === 'string' && rawTask.status.trim() ? rawTask.status.trim() : 'todo',
        priority,
        project: project._id,
        assignedTo: assigned?._id || null,
        participants,
        createdBy: taskCreator._id,
        lastUpdatedBy: resolveUser(personEmail(rawTask.lastUpdatedBy))?._id || taskCreator._id,
        dueDate: asDate(rawTask.dueDate),
        order: Number.isFinite(Number(rawTask.order)) ? Number(rawTask.order) : 0,
        completionPercent: Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0,
        comments,
        attachments
      });
      if (rawTask.id) {
        createdTasks.push({ oldId: String(rawTask.id), id: task._id });
      }
      tasksImported += 1;
    }

    const idMap = new Map(createdTasks.map((item) => [item.oldId, item.id]));
    for (const rawTask of rawTasks) {
      const newId = rawTask?.id ? idMap.get(String(rawTask.id)) : undefined;
      const dependsOn = (Array.isArray(rawTask?.dependsOn) ? rawTask.dependsOn : [])
        .map((id: any) => idMap.get(String(id)))
        .filter(Boolean);
      if (newId && dependsOn.length) {
        await ProjectTask.updateOne({ _id: newId }, { $set: { dependsOn } });
      }
    }

    imported += 1;
  }

  return { imported, skipped, tasksImported, filesImported };
};
