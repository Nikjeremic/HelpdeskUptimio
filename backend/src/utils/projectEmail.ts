import User from '../models/User';
import { enqueueEmail } from './emailQueue';
import { userDisplayName } from './projectAuth';
import { idOf } from './ticketAccess';

const appUrl = () => (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

const PROJECTS_FROM = 'Uptimio Projects';

const wrapEmail = (title: string, body: string, url: string, cta: string): string => `
  <!DOCTYPE html>
  <html>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    <div style="max-width: 640px; margin: 0 auto; padding: 20px;">
      <p style="margin: 0 0 12px; color: #047857; font-size: 13px; font-weight: 700; letter-spacing: 0.02em;">Uptimio Projects</p>
      <h2 style="margin-top: 0;">${title}</h2>
      ${body}
      <p><a href="${url}" style="display:inline-block;padding:10px 16px;background:#047857;color:#fff;text-decoration:none;border-radius:8px;">${cta}</a></p>
    </div>
  </body>
  </html>
`;

const uniqueEmails = (users: any[]): string[] => {
  const emails = new Set<string>();
  users.forEach((user) => {
    if (user?.email && user.notifyEmail !== false) {
      emails.add(String(user.email).toLowerCase());
    }
  });
  return Array.from(emails);
};

export const extractMentionUserIds = (html: string): string[] => {
  const ids = new Set<string>();
  if (!html || typeof html !== 'string') return [];
  const re = /data-user-id=["']([^"']+)["']/gi;
  let match;
  while ((match = re.exec(html))) {
    const id = String(match[1] || '').trim();
    if (id) ids.add(id);
  }
  return Array.from(ids);
};

export const resolveMentionedUsers = async (html: string) => {
  const ids = extractMentionUserIds(html);
  if (!ids.length) return [];
  return User.find({ _id: { $in: ids } }).select('firstName lastName email notifyEmail');
};

const collectProjectRecipientEmails = async (project: any): Promise<string[]> => {
  const ids = [
    idOf(project.createdBy),
    ...(project.members || []).map((member: any) => idOf(member))
  ].filter(Boolean);
  const users = await User.find({ _id: { $in: ids } }).select('email notifyEmail');
  return uniqueEmails(users);
};

export const emailsForUserIds = async (ids: string[]): Promise<string[]> => {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (!uniqueIds.length) return [];
  const users = await User.find({ _id: { $in: uniqueIds } }).select('email notifyEmail');
  return uniqueEmails(users);
};

const taskEventSentence = (
  type: string,
  actorName: string,
  taskTitle: string,
  projectName: string
): string => {
  switch (type) {
    case 'created':
      return `${actorName} created the task "${taskTitle}" in ${projectName}.`;
    case 'updated':
      return `${actorName} updated the task "${taskTitle}" in ${projectName}.`;
    case 'status-changed':
      return `${actorName} changed the status of "${taskTitle}" in ${projectName}.`;
    case 'assigned-you':
      return `${actorName} added you to the task "${taskTitle}" in ${projectName}.`;
    case 'removed-you':
      return `${actorName} removed you from the task "${taskTitle}" in ${projectName}.`;
    case 'comment-added':
      return `${actorName} commented on "${taskTitle}" in ${projectName}.`;
    case 'comment-mention':
      return `${actorName} mentioned you on "${taskTitle}" in ${projectName}.`;
    default:
      return `${actorName} ${type.replace(/-/g, ' ')} the task "${taskTitle}" in ${projectName}.`;
  }
};

const collectTaskRecipientEmails = async (task: any, _project: any): Promise<string[]> => {
  const ids = [
    idOf(task.createdBy),
    idOf(task.assignedTo),
    ...(task.participants || []).map((participant: any) => idOf(participant))
  ].filter(Boolean);
  const users = await User.find({ _id: { $in: ids } }).select('email notifyEmail');
  return uniqueEmails(users);
};

const sendTo = async (emails: string[], subject: string, html: string, actorEmail?: string) => {
  const skip = (actorEmail || '').toLowerCase();
  for (const email of emails) {
    if (email === skip) continue;
    await enqueueEmail({ to: email, subject, html, fromName: PROJECTS_FROM });
  }
};

export const sendProjectEventEmail = async ({
  project,
  actor,
  type
}: {
  project: any;
  actor: any;
  type: string;
}) => {
  const emails = await collectProjectRecipientEmails(project);
  if (!emails.length) return;
  const actorName = userDisplayName(actor);
  const url = `${appUrl()}/projects/${project._id}`;
  const subject = `Uptimio Projects: ${project.name}`;
  const intro = `${actorName} ${type.replace(/-/g, ' ')} the project "${project.name}".`;
  await sendTo(emails, subject, wrapEmail(project.name, `<p>${intro}</p>`, url, 'Open project'), actor?.email);
};

export const sendTaskEventEmail = async ({
  task,
  project,
  actor,
  type,
  recipientEmails,
  details
}: {
  task: any;
  project: any;
  actor: any;
  type: string;
  recipientEmails?: string[];
  details?: { extraItems?: Array<{ label: string; value: string }> };
}) => {
  const emails = recipientEmails?.length
    ? recipientEmails
    : await collectTaskRecipientEmails(task, project);
  if (!emails.length) return;

  const actorName = userDisplayName(actor);
  const url = `${appUrl()}/projects/${project._id}?task=${task._id}`;
  const extras = (details?.extraItems || [])
    .map((item) => `<li><strong>${item.label}:</strong> ${item.value}</li>`)
    .join('');
  const html = wrapEmail(
    task.title,
    `<p>${taskEventSentence(type, actorName, task.title, project.name)}</p>${extras ? `<ul>${extras}</ul>` : ''}`,
    url,
    'Open task'
  );
  await sendTo(emails, `Uptimio Projects: ${task.title}`, html, actor?.email);
};
