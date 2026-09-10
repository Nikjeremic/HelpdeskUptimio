import nodemailer, { Transporter } from 'nodemailer';

export type EmailChannel = 'helpdesk' | 'invoices';

export interface EmailJobData {
  to: string;
  subject: string;
  html: string;
  channel?: EmailChannel;
  fromName?: string;
}

const helpdeskTransporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'mail.uptimio.com',
  port: parseInt(process.env.EMAIL_PORT || '465', 10),
  secure: true,
  auth: {
    user: process.env.EMAIL_USER || 'support@uptimio.com',
    pass: process.env.EMAIL_PASS || ''
  },
  tls: {
    rejectUnauthorized: false
  }
});

const invoiceHost = process.env.INVOICE_EMAIL_HOST || process.env.EMAIL_HOST || 'mail.uptimio.com';
const invoiceUser = process.env.INVOICE_EMAIL_USER || '';
const invoicePass = process.env.INVOICE_EMAIL_PASS || '';

const invoiceTransporter: Transporter = invoiceUser && invoicePass
  ? nodemailer.createTransport({
      host: invoiceHost,
      port: parseInt(process.env.INVOICE_EMAIL_PORT || process.env.EMAIL_PORT || '465', 10),
      secure: true,
      auth: {
        user: invoiceUser,
        pass: invoicePass
      },
      tls: {
        rejectUnauthorized: false
      }
    })
  : helpdeskTransporter;

helpdeskTransporter.verify((error) => {
  if (error) {
    console.error('❌ Email transporter error:', error.message);
    console.warn('⚠️ Email is NOT active. The system will run, but emails will not be sent.');
  } else {
    console.log('✅ Helpdesk email server ready (support@)');
  }
});

if (invoiceUser && invoicePass && invoiceTransporter !== helpdeskTransporter) {
  invoiceTransporter.verify((error) => {
    if (error) {
      console.error('❌ Invoice email transporter error:', error.message);
    } else {
      console.log('✅ Invoice email server ready (invoices@)');
    }
  });
}

const isConfigured = (channel: EmailChannel): boolean => {
  if (channel === 'invoices') {
    return Boolean(
      (invoiceUser && invoicePass) ||
      (process.env.EMAIL_USER && process.env.EMAIL_PASS)
    );
  }
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
};

const fromFor = (channel: EmailChannel, fromName?: string): string => {
  if (channel === 'invoices') {
    const name = fromName || process.env.INVOICE_EMAIL_FROM_NAME || 'Uptimio Payments';
    const address = process.env.INVOICE_EMAIL_FROM || 'invoices@uptimio.com';
    return `${name} <${address}>`;
  }

  const name = fromName || process.env.EMAIL_FROM_NAME || 'Uptimio Helpdesk';
  const address = process.env.EMAIL_FROM || 'support@uptimio.com';
  return `${name} <${address}>`;
};

export const sendEmailNow = async ({
  to,
  subject,
  html,
  channel = 'helpdesk',
  fromName
}: EmailJobData): Promise<void> => {
  if (!isConfigured(channel)) {
    console.warn(`⚠️ Email is NOT configured - skipping send: ${to} - ${subject}`);
    return;
  }

  const transporter = channel === 'invoices' ? invoiceTransporter : helpdeskTransporter;

  try {
    await transporter.sendMail({
      from: fromFor(channel, fromName),
      to,
      subject,
      html
    });
    console.log(`📧 Email sent (${channel}): ${to} - ${subject}`);
  } catch (error: any) {
    console.error('❌ Error sending email:', error.message);
    throw error;
  }
};
