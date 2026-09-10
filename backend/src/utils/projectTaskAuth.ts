import { UserRole } from '../types';
import { idOf } from './ticketAccess';
import { canManageProject } from './projectAuth';

export const isMasterAdminUser = (user: any): boolean => user?.role === UserRole.SUPER_ADMIN;

export const getTaskCreatorId = (task: any): string => idOf(task?.createdBy);

export const isTaskCreator = (task: any, user: any): boolean => {
  if (!task || !user) return false;
  return getTaskCreatorId(task) === idOf(user._id);
};

export const isParticipantOnTask = (task: any, user: any): boolean => {
  if (!task || !user) return false;
  const userId = idOf(user._id);
  if (idOf(task.assignedTo) === userId) return true;
  return (task.participants || []).some((participant: any) => idOf(participant) === userId);
};

export const canOpenTask = (task: any, user: any, project?: any): boolean => {
  if (!user) return false;
  if (isMasterAdminUser(user)) return true;
  if (project && canManageProject(project, user)) return true;
  if (isTaskCreator(task, user)) return true;
  return isParticipantOnTask(task, user);
};

export const canCommentOnTask = (task: any, user: any, project?: any): boolean =>
  canOpenTask(task, user, project);

export const restrictedEndUserOnTask = (task: any, user: any): boolean => {
  if (!user || user.role !== UserRole.END_USER) return false;
  if (isTaskCreator(task, user)) return false;
  return isParticipantOnTask(task, user);
};

export const canManageTaskAttachments = (task: any, user: any): boolean => {
  if (!user) return false;
  if (isMasterAdminUser(user)) return true;
  if (isTaskCreator(task, user)) return true;
  return isParticipantOnTask(task, user);
};

export const canManageTaskParticipants = (task: any, user: any): boolean => {
  if (!user) return false;
  return isMasterAdminUser(user) || isTaskCreator(task, user);
};

export const normalizeId = (val: any): string => idOf(val);

export const sortedParticipantIds = (task: any): string[] =>
  (task.participants || [])
    .map((participant: any) => idOf(participant))
    .filter(Boolean)
    .sort();
