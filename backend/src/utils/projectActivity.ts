import ProjectTask from '../models/ProjectTask';
import ProjectActivity from '../models/ProjectActivity';
import { idOf } from './ticketAccess';

const normalizeUserId = (user: any): string | null => {
  if (!user) return null;
  return idOf(user._id || user) || null;
};

const getTaskActorId = (task: any): string | null => {
  const fromField = idOf(task.lastUpdatedBy);
  if (fromField) return fromField;

  const comments = task.comments || [];
  if (comments.length === 0) return null;

  let latest = comments[0];
  for (const comment of comments) {
    const commentAt = comment.createdAt ? new Date(comment.createdAt).getTime() : 0;
    const latestAt = latest.createdAt ? new Date(latest.createdAt).getTime() : 0;
    if (commentAt > latestAt) latest = comment;
  }

  const latestCommentTs = latest.createdAt ? new Date(latest.createdAt).getTime() : null;
  const updatedTs = task.updatedAt ? new Date(task.updatedAt).getTime() : null;
  if (latestCommentTs == null || updatedTs == null) return null;
  if (Math.abs(latestCommentTs - updatedTs) < 60_000) {
    return idOf(latest.createdBy) || null;
  }
  return null;
};

export const isTaskChangeByOtherUser = (task: any, userId: any): boolean => {
  const selfId = normalizeUserId({ _id: userId });
  if (!selfId) return false;
  const actorId = getTaskActorId(task);
  if (!actorId) return false;
  return actorId !== selfId;
};

const getTaskSeenDate = (activity: any, taskId: string): Date | null => {
  if (!activity?.taskSeenAt) return null;
  const raw = activity.taskSeenAt.get?.(taskId) ?? activity.taskSeenAt[taskId];
  if (!raw) return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const isTaskUnreadForUser = (task: any, userId: any, activity: any): boolean => {
  if (!isTaskChangeByOtherUser(task, userId)) return false;
  const updatedAt = task.updatedAt ? new Date(task.updatedAt) : null;
  if (!updatedAt || Number.isNaN(updatedAt.getTime())) return false;

  const taskId = idOf(task._id);
  const seenAt = getTaskSeenDate(activity, taskId);
  if (seenAt && updatedAt.getTime() <= seenAt.getTime()) return false;

  const ack = activity?.lastAcknowledgedAt ? new Date(activity.lastAcknowledgedAt) : null;
  if (ack && !Number.isNaN(ack.getTime()) && updatedAt.getTime() <= ack.getTime()) return false;

  return true;
};

export const serializeActivity = (activity: any) => {
  if (!activity) {
    return { lastAcknowledgedAt: null, taskSeenAt: {} as Record<string, string> };
  }
  const taskSeenAt: Record<string, string> = {};
  if (activity.taskSeenAt) {
    for (const [taskId, seenAt] of activity.taskSeenAt.entries()) {
      taskSeenAt[taskId] = (seenAt instanceof Date ? seenAt : new Date(seenAt)).toISOString();
    }
  }
  return {
    lastAcknowledgedAt: activity.lastAcknowledgedAt
      ? new Date(activity.lastAcknowledgedAt).toISOString()
      : null,
    taskSeenAt
  };
};

export const getOrCreateActivity = async (userId: any, projectId: any) => {
  let activity = await ProjectActivity.findOne({ user: userId, project: projectId });
  if (!activity) {
    activity = new ProjectActivity({ user: userId, project: projectId });
  }
  return activity;
};

export const loadActivityByProjectIds = async (userId: any, projectIds: any[]) => {
  const map = new Map<string, any>();
  if (!projectIds.length) return map;
  const rows = await ProjectActivity.find({ user: userId, project: { $in: projectIds } });
  for (const row of rows) {
    map.set(row.project.toString(), row);
  }
  return map;
};

export const projectHasUnreadActivity = (projectTasks: any[], userId: any, activity: any): boolean =>
  projectTasks.some((task) => isTaskUnreadForUser(task, userId, activity));

export const markTaskSeen = async (userId: any, task: any) => {
  const projectId = task.project?._id || task.project;
  const activity = await getOrCreateActivity(userId, projectId);
  const now = new Date();
  if (!activity.taskSeenAt) activity.taskSeenAt = new Map();
  activity.taskSeenAt.set(task._id.toString(), now);
  await activity.save();
  return activity;
};

export const acknowledgeProject = async (userId: any, projectId: any) => {
  const activity = await getOrCreateActivity(userId, projectId);
  const now = new Date();
  activity.lastAcknowledgedAt = now;
  const tasks = await ProjectTask.find({ project: projectId }).select('_id').lean();
  if (!activity.taskSeenAt) activity.taskSeenAt = new Map();
  for (const task of tasks) {
    activity.taskSeenAt.set(task._id.toString(), now);
  }
  await activity.save();
  return activity;
};
