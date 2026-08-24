import { enqueueEmail } from './emailQueue';

const frontendBase = (): string =>
  (process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'https://helpdesk.uptimio.com').replace(/\/$/, '');

export const invoiceViewUrl = (invoiceId: string): string =>
  `${frontendBase()}/invoice/${encodeURIComponent(String(invoiceId))}`;

const baseEmailTemplate = ({
  title,
  intro,
  actionUrl,
  actionLabel,
  footer
}: {
  title: string;
  intro: string;
  actionUrl?: string;
  actionLabel?: string;
  footer?: string;
}): string => `
  <div style="font-family:Arial,sans-serif;background:#f3f4f6;padding:24px">
    <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb">
      <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb">
        <h2 style="margin:0;color:#111827;font-size:20px">${title}</h2>
      </div>
      <div style="padding:24px">
        <p style="margin:0 0 16px 0;color:#374151">${intro}</p>
        ${actionUrl ? `<p style="margin:16px 0"><a href="${actionUrl}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#fff;border-radius:6px;text-decoration:none">${actionLabel || 'Open'}</a></p>` : ''}
        ${footer ? `<p style="margin-top:16px;color:#6b7280;font-size:12px">${footer}</p>` : ''}
      </div>
    </div>
  </div>`;

const sendInvoiceMail = async (to: string, subject: string, html: string): Promise<void> => {
  try {
    await enqueueEmail({ to, subject, html, channel: 'invoices' });
  } catch (error: any) {
    console.error('❌ Invoice email enqueue error:', error.message);
  }
};

export const sendInvoiceCreatedEmail = async (
  toEmail: string,
  invoiceId: string,
  clientName: string
): Promise<void> => {
  const viewUrl = invoiceViewUrl(invoiceId);
  await sendInvoiceMail(
    toEmail,
    'Uptimio Payment Services - New Invoice',
    baseEmailTemplate({
      title: 'New Invoice Available - Uptimio',
      intro: `Hello${clientName ? ' ' + clientName : ''},<br><br>Please find your new invoice from Uptimio agency. You can view or download it using the link below:<br><br>Thank you for working with Uptimio agency.<br><br>Uptimio - Your reliable partner for IT solutions`,
      actionUrl: viewUrl,
      actionLabel: 'View Invoice',
      footer: 'Thank you for your cooperation with Uptimio agency.'
    })
  );
};

export const sendInvoiceReminderEmail = async (
  toEmail: string,
  invoiceId: string,
  clientName: string
): Promise<void> => {
  const viewUrl = invoiceViewUrl(invoiceId);
  await sendInvoiceMail(
    toEmail,
    'Uptimio Payment Services - Payment Reminder',
    baseEmailTemplate({
      title: 'Payment reminder',
      intro: `Hello${clientName ? ' ' + clientName : ''}, this is a friendly reminder that your invoice is awaiting payment. You can view or download it here:`,
      actionUrl: viewUrl,
      actionLabel: 'View invoice',
      footer: 'If you have already paid, please ignore this message.'
    })
  );
};

export const sendPaymentConfirmationEmail = async (
  toEmail: string,
  invoiceId: string,
  clientName: string
): Promise<void> => {
  const viewUrl = invoiceViewUrl(invoiceId);
  await sendInvoiceMail(
    toEmail,
    'Uptimio Payment Services - Payment Confirmation',
    baseEmailTemplate({
      title: 'Payment Confirmation - Thank You!',
      intro: `Hello${clientName ? ' ' + clientName : ''},<br><br>Thank you for your payment! Your invoice has been successfully marked as paid.<br><br>You can view your paid invoice and download a receipt using the link below.`,
      actionUrl: viewUrl,
      actionLabel: 'View Paid Invoice',
      footer: 'Thank you for your payment and for choosing Uptimio services.'
    })
  );
};

export const sendDailyOverdueReminderEmail = async (
  toEmail: string,
  clientName: string,
  invoiceCount: number,
  totalAmount: number,
  oldestCreatedAt: Date
): Promise<void> => {
  await sendInvoiceMail(
    toEmail,
    `Uptimio Payment Services - ${invoiceCount} Unpaid Invoices Require Immediate Attention`,
    baseEmailTemplate({
      title: 'Urgent: Multiple Unpaid Invoices',
      intro: `Hello${clientName ? ' ' + clientName : ''},<br><br>We noticed that you currently have <strong>${invoiceCount} unpaid invoices</strong> totaling <strong>$${totalAmount.toFixed(2)}</strong>.<br><br>Your oldest unpaid invoice is from ${new Date(oldestCreatedAt).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' })}.<br><br>To avoid any service interruptions and late fees, please settle your outstanding invoices as soon as possible.`,
      actionUrl: `${frontendBase()}/invoices`,
      actionLabel: 'View All Invoices',
      footer: 'This is an automated reminder. You will receive daily reminders until all invoices are paid.'
    })
  );
};
