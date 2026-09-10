import { sendNotification } from './notificationService';
import { userDisplayName } from './projectAuth';
import { idOf } from './ticketAccess';

export const notifyProjectUsers = async ({
  recipientIds,
  companyId,
  type,
  title,
  message,
  relatedProject,
  relatedTask,
  relatedUser
}: {
  recipientIds: string[];
  companyId: string;
  type: 'PROJECT_MENTION' | 'PROJECT_TASK_UPDATED';
  title: string;
  message: string;
  relatedProject?: string;
  relatedTask?: string;
  relatedUser?: string;
}) => {
  const unique = [...new Set(recipientIds.filter(Boolean))];
  if (!unique.length || !companyId) return;

  await sendNotification({
    recipientIds: unique,
    company: companyId,
    type,
    title,
    message,
    relatedProject,
    relatedTask,
    relatedUser
  });
};

export const idsOfTaskPeople = (task: any): string[] =>
  [
    ...new Set(
      [idOf(task.createdBy), idOf(task.assignedTo), ...(task.participants || []).map((person: any) => idOf(person))].filter(
        Boolean
      )
    )
  ];

export const columnTitleOf = (project: any, statusId?: string | null): string => {
  if (!statusId) return '';
  const column = (project?.columns || []).find((item: any) => item.id === statusId);
  return column?.title || String(statusId);
};

export const notifyTaskPeople = async ({
  recipientIds,
  actorId,
  companyId,
  projectId,
  taskId,
  message
}: {
  recipientIds: string[];
  actorId: string;
  companyId: string;
  projectId: string;
  taskId: string;
  message: string;
}) =>
  notifyProjectUsers({
    recipientIds: recipientIds.filter((id) => id && id !== actorId),
    companyId,
    type: 'PROJECT_TASK_UPDATED',
    title: 'Uptimio Projects',
    message,
    relatedProject: projectId,
    relatedTask: taskId
  });

export const createMentionNotifications = async ({
  mentionedUserIds,
  actor,
  task,
  project,
  commentId
}: {
  mentionedUserIds: string[];
  actor: any;
  task: any;
  project: any;
  commentId?: string;
}) => {
  const actorId = idOf(actor._id);
  const recipients = mentionedUserIds.filter((id) => id && id !== actorId);
  if (!recipients.length) return;

  await notifyProjectUsers({
    recipientIds: recipients,
    companyId: idOf(project.company),
    type: 'PROJECT_MENTION',
    title: 'Uptimio Projects',
    message: `${userDisplayName(actor)} mentioned you on "${task.title}"${commentId ? '' : ''}`,
    relatedProject: idOf(project._id),
    relatedTask: idOf(task._id),
    relatedUser: actorId
  });
};
