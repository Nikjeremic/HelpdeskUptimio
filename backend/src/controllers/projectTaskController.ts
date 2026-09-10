import fs from 'fs';
import { Response } from 'express';
import mongoose from 'mongoose';
import ProjectTask from '../models/ProjectTask';
import { PROJECT_USER_FIELDS, canManageProject, userDisplayName } from '../utils/projectAuth';
import {
  canCommentOnTask,
  canManageTaskAttachments,
  canManageTaskParticipants,
  canOpenTask,
  isMasterAdminUser,
  isTaskCreator,
  normalizeId,
  restrictedEndUserOnTask,
  sortedParticipantIds
} from '../utils/projectTaskAuth';
import { assertStatusAllowedByDepends } from '../utils/projectTaskDepends';
import { markTaskSeen, acknowledgeProject, isTaskUnreadForUser, serializeActivity } from '../utils/projectActivity';
import ProjectActivity from '../models/ProjectActivity';
import { extractMentionUserIds, resolveMentionedUsers, sendTaskEventEmail, emailsForUserIds } from '../utils/projectEmail';
import {
  createMentionNotifications,
  notifyTaskPeople,
  idsOfTaskPeople,
  columnTitleOf
} from '../utils/projectNotifications';
import { projectAttachmentPath, safeRemoveProjectFile, uploadProjectFile } from '../utils/projectUploads';
import { loadProjectContext } from './projectController';
import { idOf } from '../utils/ticketAccess';

const attachPopulates = (query: any) =>
  query
    .populate('assignedTo', PROJECT_USER_FIELDS)
    .populate('participants', PROJECT_USER_FIELDS)
    .populate('createdBy', PROJECT_USER_FIELDS)
    .populate('lastUpdatedBy', PROJECT_USER_FIELDS)
    .populate('dependsOn', 'title status _id')
    .populate('comments.createdBy', PROJECT_USER_FIELDS)
    .populate('comments.attachments.uploadedBy', PROJECT_USER_FIELDS)
    .populate('comments.versions.editedBy', PROJECT_USER_FIELDS)
    .populate('attachments.uploadedBy', PROJECT_USER_FIELDS);

const loadTaskContext = async (req: any, res: Response, taskId: string) => {
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    res.status(400).json({ message: 'Invalid task id' });
    return null;
  }
  const task = await ProjectTask.findById(taskId);
  if (!task) {
    res.status(404).json({ message: 'Task not found' });
    return null;
  }
  const ctx = await loadProjectContext(req, res, String(task.project));
  if (!ctx) return null;
  req.projectCompany = ctx.company;
  return { ...ctx, task };
};

const touchTaskActor = (task: any, userId: any) => {
  task.lastUpdatedBy = userId;
};

export const bindProjectCompanyForUpload = async (req: any, res: Response, next: any) => {
  const ctx = await loadTaskContext(req, res, req.params.taskId || req.params.id);
  if (!ctx) return;
  req.projectContext = ctx;
  req.projectCompany = ctx.company;
  next();
};

export const handleProjectUpload = (req: any, res: Response, next: any) => {
  uploadProjectFile.single('file')(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'File exceeds maximum allowed size' });
      }
      return res.status(400).json({ message: err.message || 'Upload failed' });
    }
    next();
  });
};

export const optionalProjectUpload = (req: any, res: Response, next: any) => {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('multipart/form-data')) return next();
  return handleProjectUpload(req, res, next);
};

export const listProjectTasks = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const activity = await ProjectActivity.findOne({ user: req.user._id, project: ctx.project._id });
    const tasks = await attachPopulates(ProjectTask.find({ project: ctx.project._id })).sort({
      order: 1,
      createdAt: -1
    });
    const data = tasks.map((task: any) => {
      const object = task.toObject();
      object.hasUnreadActivity = isTaskUnreadForUser(task, req.user._id, activity);
      return object;
    });
    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading tasks' });
  }
};

export const getProjectTask = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    if (!canOpenTask(ctx.task, req.user, ctx.project)) {
      return res.status(403).json({ message: 'You are not assigned to this task' });
    }
    const task = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: task });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading task' });
  }
};

export const createProjectTask = async (req: any, res: Response) => {
  try {
    const ctx = await loadProjectContext(req, res, req.params.id);
    if (!ctx) return;
    const { attachments: _strip, ...body } = req.body || {};
    if (!body.title || !String(body.title).trim()) {
      return res.status(400).json({ message: 'Task title is required' });
    }
    const task = new ProjectTask({
      title: String(body.title).trim(),
      description: body.description || '',
      status: body.status || ctx.project.columns?.[0]?.id || 'todo',
      priority: body.priority || 'medium',
      project: ctx.project._id,
      dueDate: body.dueDate || null,
      dependsOn: body.dependsOn || [],
      completionPercent: body.completionPercent || 0,
      order: body.order || 0,
      createdBy: req.user._id,
      lastUpdatedBy: req.user._id
    });
    if (Array.isArray(body.participants) && body.participants.length > 0) {
      task.participants = body.participants;
      task.assignedTo = body.assignedTo || body.participants[0];
    } else if (body.assignedTo) {
      task.assignedTo = body.assignedTo;
      task.participants = [body.assignedTo];
    } else {
      task.assignedTo = req.user._id;
      task.participants = [req.user._id];
    }
    const creatorId = String(req.user._id);
    const participantIds = (task.participants || []).map((id: any) => String(id));
    if (!participantIds.includes(creatorId)) {
      task.participants = [req.user._id, ...(task.participants || [])] as any;
    }
    if (!task.assignedTo) task.assignedTo = req.user._id;
    await task.save();
    const created = await attachPopulates(ProjectTask.findById(task._id));
    const actorId = idOf(req.user._id);
    const assignedIds = idsOfTaskPeople(created).filter((id) => id !== actorId);
    if (assignedIds.length) {
      const actorName = userDisplayName(req.user);
      notifyTaskPeople({
        recipientIds: assignedIds,
        actorId,
        companyId: idOf(ctx.company._id),
        projectId: idOf(ctx.project._id),
        taskId: idOf(created._id),
        message: `${actorName} assigned you to "${created.title}"`
      }).catch(() => undefined);
      sendTaskEventEmail({
        task: created,
        project: ctx.project,
        actor: req.user,
        type: 'assigned-you',
        recipientEmails: await emailsForUserIds(assignedIds)
      }).catch(() => undefined);
    }
    res.status(201).json({ success: true, data: created });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error creating task' });
  }
};

export const updateProjectTask = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    if (!canCommentOnTask(ctx.task, req.user, ctx.project)) {
      return res.status(403).json({ message: 'You cannot update this task' });
    }

    let updateData: any = { ...req.body };
    delete updateData.attachments;
    delete updateData.project;
    delete updateData.createdBy;

    const participantAllowed = canManageTaskParticipants(ctx.task, req.user);
    if (Array.isArray(updateData.participants)) {
      if (!participantAllowed) {
        const next = [...new Set(updateData.participants.map((id: any) => String(id)))].sort();
        const cur = sortedParticipantIds(ctx.task);
        if (JSON.stringify(next) !== JSON.stringify(cur)) {
          return res.status(403).json({ message: 'Only the task creator can change who is on this task' });
        }
        delete updateData.participants;
      } else {
        const uniqueParticipants = [...new Set(updateData.participants.map((id: any) => String(id)))];
        updateData.participants = uniqueParticipants;
        if (!updateData.assignedTo && uniqueParticipants.length > 0) {
          updateData.assignedTo = uniqueParticipants[0];
        }
      }
    }
    if (updateData.assignedTo !== undefined && !participantAllowed) {
      if (normalizeId(updateData.assignedTo) !== normalizeId(ctx.task.assignedTo)) {
        return res.status(403).json({ message: 'Only the task creator can change who is on this task' });
      }
      delete updateData.assignedTo;
    }
    if (updateData.completionPercent !== undefined) {
      const percent = Number(updateData.completionPercent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        return res.status(400).json({ message: 'completionPercent must be between 0 and 100' });
      }
      updateData.completionPercent = Math.round(percent);
    }
    if (restrictedEndUserOnTask(ctx.task, req.user)) {
      const stripped: any = {};
      if (updateData.status !== undefined) stripped.status = updateData.status;
      if (updateData.order !== undefined) stripped.order = updateData.order;
      if (updateData.completionPercent !== undefined) stripped.completionPercent = updateData.completionPercent;
      updateData = stripped;
    }

    const blocked = await assertStatusAllowedByDepends(
      ctx.task,
      ctx.project,
      updateData.status !== undefined ? updateData.status : undefined
    );
    if (blocked) return res.status(400).json({ message: blocked });

    const beforeIds = idsOfTaskPeople(ctx.task);
    const beforeStatus = String(ctx.task.status || '');
    const beforeTitle = String(ctx.task.title || '');
    const beforePriority = String(ctx.task.priority || '');
    const beforeDue = ctx.task.dueDate ? String(ctx.task.dueDate).slice(0, 10) : '';
    const beforeDescription = String(ctx.task.description || '');
    const beforePercent = Number(ctx.task.completionPercent || 0);
    const beforeDepends = (ctx.task.dependsOn || [])
      .map((dep: any) => idOf(dep))
      .filter(Boolean)
      .sort()
      .join(',');

    const task = await attachPopulates(
      ProjectTask.findByIdAndUpdate(
        ctx.task._id,
        { ...updateData, lastUpdatedBy: req.user._id },
        { new: true, runValidators: true }
      )
    );

    const actorId = idOf(req.user._id);
    const actorName = userDisplayName(req.user);
    const companyId = idOf(ctx.company._id);
    const projectId = idOf(ctx.project._id);
    const taskId = idOf(task._id);
    const afterIds = idsOfTaskPeople(task);
    const addedIds = afterIds.filter((id) => !beforeIds.includes(id));
    const removedIds = beforeIds.filter((id) => !afterIds.includes(id));
    const others = afterIds.filter((id) => !addedIds.includes(id));
    const statusChanged = updateData.status !== undefined && String(task.status || '') !== beforeStatus;
    const detailsChanged =
      (updateData.title !== undefined && String(task.title || '') !== beforeTitle) ||
      (updateData.priority !== undefined && String(task.priority || '') !== beforePriority) ||
      (updateData.dueDate !== undefined &&
        (task.dueDate ? String(task.dueDate).slice(0, 10) : '') !== beforeDue) ||
      (updateData.description !== undefined && String(task.description || '') !== beforeDescription) ||
      (updateData.completionPercent !== undefined && Number(task.completionPercent || 0) !== beforePercent) ||
      (updateData.dependsOn !== undefined &&
        (task.dependsOn || [])
          .map((dep: any) => idOf(dep))
          .filter(Boolean)
          .sort()
          .join(',') !== beforeDepends);

    if (addedIds.length) {
      notifyTaskPeople({
        recipientIds: addedIds,
        actorId,
        companyId,
        projectId,
        taskId,
        message: `${actorName} added you to "${task.title}"`
      }).catch(() => undefined);
      sendTaskEventEmail({
        task,
        project: ctx.project,
        actor: req.user,
        type: 'assigned-you',
        recipientEmails: await emailsForUserIds(addedIds)
      }).catch(() => undefined);
    }

    if (removedIds.length) {
      notifyTaskPeople({
        recipientIds: removedIds,
        actorId,
        companyId,
        projectId,
        taskId,
        message: `${actorName} removed you from "${task.title}"`
      }).catch(() => undefined);
      sendTaskEventEmail({
        task,
        project: ctx.project,
        actor: req.user,
        type: 'removed-you',
        recipientEmails: await emailsForUserIds(removedIds)
      }).catch(() => undefined);
    }

    if (statusChanged) {
      const statusLabel = columnTitleOf(ctx.project, task.status);
      notifyTaskPeople({
        recipientIds: others,
        actorId,
        companyId,
        projectId,
        taskId,
        message: `${actorName} moved "${task.title}" to ${statusLabel}`
      }).catch(() => undefined);
      sendTaskEventEmail({
        task,
        project: ctx.project,
        actor: req.user,
        type: 'status-changed',
        recipientEmails: await emailsForUserIds(others),
        details: { extraItems: [{ label: 'New status', value: statusLabel }] }
      }).catch(() => undefined);
    } else if (detailsChanged) {
      notifyTaskPeople({
        recipientIds: others,
        actorId,
        companyId,
        projectId,
        taskId,
        message: `${actorName} updated "${task.title}"`
      }).catch(() => undefined);
      sendTaskEventEmail({
        task,
        project: ctx.project,
        actor: req.user,
        type: 'updated',
        recipientEmails: await emailsForUserIds(others)
      }).catch(() => undefined);
    }

    res.json({ success: true, data: task });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating task' });
  }
};

export const updateProjectTaskStatus = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    if (!canCommentOnTask(ctx.task, req.user, ctx.project)) {
      return res.status(403).json({ message: 'You cannot change this task status' });
    }
    const { status, order } = req.body;
    const blocked = await assertStatusAllowedByDepends(ctx.task, ctx.project, status);
    if (blocked) return res.status(400).json({ message: blocked });
    const task = await attachPopulates(
      ProjectTask.findByIdAndUpdate(
        ctx.task._id,
        { status, order, lastUpdatedBy: req.user._id },
        { new: true }
      )
    );
    const actorId = idOf(req.user._id);
    const actorName = userDisplayName(req.user);
    const statusLabel = columnTitleOf(ctx.project, task.status);
    notifyTaskPeople({
      recipientIds: idsOfTaskPeople(task),
      actorId,
      companyId: idOf(ctx.company._id),
      projectId: idOf(ctx.project._id),
      taskId: idOf(task._id),
      message: `${actorName} moved "${task.title}" to ${statusLabel}`
    }).catch(() => undefined);
    sendTaskEventEmail({
      task,
      project: ctx.project,
      actor: req.user,
      type: 'status-changed',
      details: { extraItems: [{ label: 'New status', value: statusLabel }] }
    }).catch(() => undefined);
    res.json({ success: true, data: task });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating status' });
  }
};

export const deleteProjectTask = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    const allowed =
      isMasterAdminUser(req.user) || isTaskCreator(ctx.task, req.user) || canManageProject(ctx.project, req.user);
    if (!allowed) {
      return res.status(403).json({ message: 'You do not have permission to delete this task' });
    }
    const slug = ctx.company.uploadSlug;
    if (slug) {
      (ctx.task.attachments || []).forEach((file: any) => safeRemoveProjectFile(slug, file.storedFilename));
      (ctx.task.comments || []).forEach((comment: any) => {
        (comment.attachments || []).forEach((file: any) => safeRemoveProjectFile(slug, file.storedFilename));
      });
    }
    await ProjectTask.findByIdAndDelete(ctx.task._id);
    res.json({ success: true, message: 'Task deleted' });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting task' });
  }
};

const downloadAttachment = (res: Response, slug: string | undefined, att: any) => {
  if (!slug) {
    res.status(404).json({ message: 'File missing on server' });
    return;
  }
  const filePath = projectAttachmentPath(slug, att.storedFilename);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ message: 'File missing on server' });
    return;
  }
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(att.originalName)}"`);
  res.type(att.mimeType || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
};

export const addTaskAttachment = async (req: any, res: Response) => {
  try {
    const ctx = req.projectContext || (await loadTaskContext(req, res, req.params.taskId));
    if (!ctx) return;
    if (!req.file) return res.status(400).json({ message: 'No file uploaded (use field name: file)' });
    if (!canManageTaskAttachments(ctx.task, req.user)) {
      safeRemoveProjectFile(ctx.company.uploadSlug, req.file.filename);
      return res.status(403).json({ message: 'You do not have permission to add attachments' });
    }
    ctx.task.attachments.push({
      originalName: (req.file.originalname || 'file').slice(0, 500),
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype || '',
      size: Number(req.file.size) || 0,
      uploadedBy: req.user._id
    });
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.status(201).json({ success: true, data: out });
  } catch (error: any) {
    if (req.file?.filename) safeRemoveProjectFile(req.projectCompany?.uploadSlug, req.file.filename);
    res.status(500).json({ message: error.message || 'Error uploading file' });
  }
};

export const downloadTaskAttachment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    const att = (ctx.task.attachments as any).id(req.params.attachmentId);
    if (!att) return res.status(404).json({ message: 'Attachment not found' });
    downloadAttachment(res, ctx.company.uploadSlug, att);
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error downloading file' });
  }
};

export const deleteTaskAttachment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    if (!canManageTaskAttachments(ctx.task, req.user)) {
      return res.status(403).json({ message: 'You do not have permission to remove attachments' });
    }
    const att = (ctx.task.attachments as any).id(req.params.attachmentId);
    if (!att) return res.status(404).json({ message: 'Attachment not found' });
    safeRemoveProjectFile(ctx.company.uploadSlug, att.storedFilename);
    att.deleteOne();
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: out });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting file' });
  }
};

export const addTaskComment = async (req: any, res: Response) => {
  try {
    const ctx = req.projectContext || (await loadTaskContext(req, res, req.params.taskId));
    if (!ctx) return;
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const trimmed = rawText.trim();
    if (!trimmed && !req.file) {
      return res.status(400).json({ message: 'Comment text or a file attachment is required' });
    }
    if (!canCommentOnTask(ctx.task, req.user, ctx.project)) {
      if (req.file?.filename) safeRemoveProjectFile(ctx.company.uploadSlug, req.file.filename);
      return res.status(403).json({ message: 'You cannot comment on this task' });
    }
    if (req.file && !canManageTaskAttachments(ctx.task, req.user)) {
      safeRemoveProjectFile(ctx.company.uploadSlug, req.file.filename);
      return res.status(403).json({ message: 'You cannot attach files to comments on this task' });
    }

    const newComment: any = {
      text: trimmed || '<p><em>(Attachment)</em></p>',
      createdBy: req.user._id,
      attachments: []
    };
    if (req.file) {
      newComment.attachments.push({
        originalName: (req.file.originalname || 'file').slice(0, 500),
        storedFilename: req.file.filename,
        mimeType: req.file.mimetype || '',
        size: Number(req.file.size) || 0,
        uploadedBy: req.user._id
      });
    }
    ctx.task.comments.push(newComment);
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();

    const savedComment = ctx.task.comments[ctx.task.comments.length - 1];
    const mentionedUsers = await resolveMentionedUsers(trimmed);
    const mentionedIds = mentionedUsers.map((user) => String(user._id));
    await createMentionNotifications({
      mentionedUserIds: mentionedIds,
      actor: req.user,
      task: ctx.task,
      project: ctx.project,
      commentId: String(savedComment?._id || '')
    });
    const preview = trimmed.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const actorId = idOf(req.user._id);
    const actorName = userDisplayName(req.user);
    const commentRecipients = idsOfTaskPeople(ctx.task).filter((id) => !mentionedIds.includes(id));
    notifyTaskPeople({
      recipientIds: commentRecipients,
      actorId,
      companyId: idOf(ctx.company._id),
      projectId: idOf(ctx.project._id),
      taskId: idOf(ctx.task._id),
      message: `${actorName} commented on "${ctx.task.title}"`
    }).catch(() => undefined);
    sendTaskEventEmail({
      task: ctx.task,
      project: ctx.project,
      actor: req.user,
      type: 'comment-added',
      recipientEmails: await emailsForUserIds(commentRecipients),
      details: { extraItems: [{ label: 'Comment preview', value: preview || '(Attachment)' }] }
    }).catch(() => undefined);
    const mentionEmails = mentionedUsers
      .map((user) => user.email)
      .filter((email) => email && email.toLowerCase() !== String(req.user.email || '').toLowerCase()) as string[];
    if (mentionEmails.length) {
      sendTaskEventEmail({
        task: ctx.task,
        project: ctx.project,
        actor: req.user,
        type: 'comment-mention',
        recipientEmails: mentionEmails,
        details: { extraItems: [{ label: 'Comment preview', value: preview || '(Attachment)' }] }
      }).catch(() => undefined);
    }

    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: out });
  } catch (error: any) {
    if (req.file?.filename) safeRemoveProjectFile(req.projectCompany?.uploadSlug, req.file.filename);
    res.status(500).json({ message: error.message || 'Error adding comment' });
  }
};

export const updateTaskComment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    const trimmed = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!trimmed) return res.status(400).json({ message: 'Comment text is required' });
    if (!canCommentOnTask(ctx.task, req.user, ctx.project)) {
      return res.status(403).json({ message: 'You cannot edit comments on this task' });
    }
    const comment = (ctx.task.comments as any).id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    if (idOf(comment.createdBy) !== idOf(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to edit this comment' });
    }
    if (comment.text !== trimmed) {
      const previousText = comment.text;
      comment.versions = comment.versions || [];
      comment.versions.push({
        text: previousText,
        editedAt: comment.updatedAt || comment.createdAt || new Date(),
        editedBy: comment.createdBy
      });
      comment.text = trimmed;
      comment.updatedAt = new Date();
      touchTaskActor(ctx.task, req.user._id);
      await ctx.task.save();
      const prevIds = new Set(extractMentionUserIds(previousText));
      const mentionedUsers = await resolveMentionedUsers(trimmed);
      const newlyMentioned = mentionedUsers.filter((user) => user._id && !prevIds.has(String(user._id)));
      await createMentionNotifications({
        mentionedUserIds: newlyMentioned.map((user) => String(user._id)),
        actor: req.user,
        task: ctx.task,
        project: ctx.project,
        commentId: String(comment._id)
      });
    }
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: out });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error updating comment' });
  }
};

export const deleteTaskComment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    const comment = (ctx.task.comments as any).id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    const allowed =
      idOf(comment.createdBy) === idOf(req.user._id) ||
      isMasterAdminUser(req.user) ||
      canManageProject(ctx.project, req.user);
    if (!allowed) {
      return res.status(403).json({ message: 'Not authorized to delete this comment' });
    }
    (comment.attachments || []).forEach((file: any) =>
      safeRemoveProjectFile(ctx.company.uploadSlug, file.storedFilename)
    );
    comment.deleteOne();
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: out });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting comment' });
  }
};

export const addCommentAttachment = async (req: any, res: Response) => {
  try {
    const ctx = req.projectContext || (await loadTaskContext(req, res, req.params.taskId));
    if (!ctx) return;
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
    if (!canManageTaskAttachments(ctx.task, req.user)) {
      safeRemoveProjectFile(ctx.company.uploadSlug, req.file.filename);
      return res.status(403).json({ message: 'You cannot attach files to comments' });
    }
    const comment = (ctx.task.comments as any).id(req.params.commentId);
    if (!comment) {
      safeRemoveProjectFile(ctx.company.uploadSlug, req.file.filename);
      return res.status(404).json({ message: 'Comment not found' });
    }
    comment.attachments = comment.attachments || [];
    comment.attachments.push({
      originalName: (req.file.originalname || 'file').slice(0, 500),
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype || '',
      size: Number(req.file.size) || 0,
      uploadedBy: req.user._id
    });
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.status(201).json({ success: true, data: out });
  } catch (error: any) {
    if (req.file?.filename) safeRemoveProjectFile(req.projectCompany?.uploadSlug, req.file.filename);
    res.status(500).json({ message: error.message || 'Error uploading file' });
  }
};

export const downloadCommentAttachment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    const comment = (ctx.task.comments as any).id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    const att = comment.attachments.id(req.params.attachmentId);
    if (!att) return res.status(404).json({ message: 'Attachment not found' });
    downloadAttachment(res, ctx.company.uploadSlug, att);
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error downloading file' });
  }
};

export const deleteCommentAttachment = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    if (!canManageTaskAttachments(ctx.task, req.user)) {
      return res.status(403).json({ message: 'You cannot remove comment attachments' });
    }
    const comment = (ctx.task.comments as any).id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    const att = comment.attachments.id(req.params.attachmentId);
    if (!att) return res.status(404).json({ message: 'Attachment not found' });
    safeRemoveProjectFile(ctx.company.uploadSlug, att.storedFilename);
    att.deleteOne();
    touchTaskActor(ctx.task, req.user._id);
    await ctx.task.save();
    const out = await attachPopulates(ProjectTask.findById(ctx.task._id));
    res.json({ success: true, data: out });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting file' });
  }
};

export const markTaskSeenHandler = async (req: any, res: Response) => {
  try {
    const ctx = await loadTaskContext(req, res, req.params.taskId);
    if (!ctx) return;
    let activity = await markTaskSeen(req.user._id, ctx.task);
    const tasks = await ProjectTask.find({ project: ctx.project._id })
      .select('updatedAt lastUpdatedBy comments')
      .lean();
    const hasUnreadActivity = tasks.some((row) => isTaskUnreadForUser(row, req.user._id, activity));
    if (!hasUnreadActivity) {
      activity = await acknowledgeProject(req.user._id, ctx.project._id);
    }
    res.json({
      success: true,
      data: {
        projectId: String(ctx.project._id),
        ...serializeActivity(activity),
        hasUnreadActivity
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error marking task seen' });
  }
};
