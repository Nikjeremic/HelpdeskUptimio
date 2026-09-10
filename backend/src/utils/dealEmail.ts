import User from '../models/User';
import { enqueueEmail } from './emailQueue';
import { UserRole, UserStatus } from '../types';

const appUrl = () =>
  (process.env.APP_URL || process.env.CLIENT_URL || process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:3000')
    .replace(/\/$/, '');

const DEAL_FROM = 'Uptimio Deal';
const DEAL_SUBJECT = 'Uptimio Deal';

export type DealEmailAction = 'created' | 'updated' | 'deleted';

const wrapEmail = (title: string, body: string, url: string, cta: string): string => `
  <!DOCTYPE html>
  <html>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    <div style="max-width: 640px; margin: 0 auto; padding: 20px;">
      <p style="margin: 0 0 12px; color: #047857; font-size: 13px; font-weight: 700; letter-spacing: 0.02em;">Uptimio Deal</p>
      <h2 style="margin-top: 0;">${title}</h2>
      ${body}
      <p><a href="${url}" style="display:inline-block;padding:10px 16px;background:#047857;color:#fff;text-decoration:none;border-radius:8px;">${cta}</a></p>
    </div>
  </body>
  </html>
`;

const uniqueEmails = (values: Array<string | undefined | null>): string[] => {
  const emails = new Set<string>();
  values.forEach((value) => {
    const email = String(value || '').trim().toLowerCase();
    if (email) emails.add(email);
  });
  return Array.from(emails);
};

const sentenceFor = (action: DealEmailAction, dealName: string, companyName: string): string => {
  const company = companyName ? ` for ${companyName}` : '';
  if (action === 'created') {
    return `A new deal “${dealName}” was created${company}.`;
  }
  if (action === 'deleted') {
    return `Deal “${dealName}” was removed${company}.`;
  }
  return `Deal “${dealName}” was updated${company}.`;
};

export const sendDealEventEmail = async ({
  company,
  dealId,
  dealName,
  action,
  actorEmail
}: {
  company: { _id?: unknown; email?: string; name?: string } | null | undefined;
  dealId: string;
  dealName: string;
  action: DealEmailAction;
  actorEmail?: string;
}): Promise<void> => {
  if (!company?._id) {
    return;
  }

  const clientAdmins = await User.find({
    role: UserRole.CLIENT_ADMIN,
    company: company._id,
    status: UserStatus.ACTIVE,
    canViewDeals: true
  }).select('email notifyEmail');

  const emails = uniqueEmails([
    company.email,
    ...clientAdmins
      .filter((user) => user.notifyEmail !== false)
      .map((user) => user.email)
  ]).filter((email) => email !== String(actorEmail || '').trim().toLowerCase());

  if (!emails.length) {
    return;
  }

  const deleted = action === 'deleted';
  const url = deleted ? `${appUrl()}/deals` : `${appUrl()}/deal/${encodeURIComponent(dealId)}`;
  const html = wrapEmail(
    dealName,
    `<p>${sentenceFor(action, dealName, company.name || '')}</p>`,
    url,
    deleted ? 'Open deals' : 'View deal'
  );

  await Promise.all(
    emails.map((to) =>
      enqueueEmail({ to, subject: DEAL_SUBJECT, html, fromName: DEAL_FROM }).catch((error: any) => {
        console.error('❌ Deal email enqueue error:', error.message);
      })
    )
  );
};
