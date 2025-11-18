import nodemailer from 'nodemailer';
import { IUser } from '../models/User';
import { ITicket } from '../models/Ticket';

// Kreiraj transporter za slanje email-ova
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'mail.uptimio.com',
  port: parseInt(process.env.EMAIL_PORT || '465'),
  secure: true, // true za port 465 (SSL/TLS)
  auth: {
    user: process.env.EMAIL_USER || 'support@uptimio.com',
    pass: process.env.EMAIL_PASS || ''
  },
  tls: {
    rejectUnauthorized: false // Za self-signed certifikate
  }
});

// Verifikuj transporter
transporter.verify((error, success) => {
  if (error) {
    console.error('❌ Email transporter greška:', error.message);
    console.warn('⚠️ Email funkcionalnost NIJE aktivna. Sistem će raditi, ali mejlovi neće biti poslati.');
    console.warn('⚠️ Proveri EMAIL_USER i EMAIL_PASS kredencijale u .env fajlu.');
  } else {
    console.log('✅ Email server spreman za slanje poruka');
  }
});

// Helper funkcija za slanje email-a
const sendEmail = async (to: string, subject: string, html: string): Promise<void> => {
  // Proveri da li je email konfigurisan
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn(`⚠️ Email NIJE konfigurisan - preskačem slanje: ${to} - ${subject}`);
    return;
  }

  try {
    const mailOptions = {
      from: `${process.env.EMAIL_FROM_NAME || 'Uptimio Helpdesk'} <${process.env.EMAIL_FROM || 'support@uptimio.com'}>`,
      to,
      subject,
      html
    };

    await transporter.sendMail(mailOptions);
    console.log(`📧 Email poslat: ${to} - ${subject}`);
  } catch (error: any) {
    console.error('❌ Greška pri slanju email-a:', error.message);
    console.warn('⚠️ Email NIJE poslat, ali sistem nastavlja sa radom');
    // Ne bacaj error - sistem nastavlja da radi
  }
};

// Email template for created account
export const sendAccountCreatedEmail = async (user: IUser, temporaryPassword?: string): Promise<void> => {
  const subject = 'Welcome to Uptimio Helpdesk!';
  
  const roleNames: { [key: string]: string } = {
    'END_USER': 'End User',
    'CLIENT_ADMIN': 'Client Administrator',
    'AGENT': 'Support Agent',
    'SUPER_ADMIN': 'Super Administrator'
  };

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #10b981, #059669); padding: 30px; text-align: center; color: white; border-radius: 10px 10px 0 0; }
        .header h1 { margin: 0; font-size: 28px; }
        .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        .info-box { background: white; padding: 20px; border-left: 4px solid #10b981; margin: 20px 0; border-radius: 5px; }
        .info-box h3 { margin-top: 0; color: #10b981; }
        .credentials { background: #e5e7eb; padding: 15px; border-radius: 5px; margin: 15px 0; }
        .button { display: inline-block; background: #10b981; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🎉 Welcome!</h1>
        </div>
        <div class="content">
          <p>Dear <strong>${user.firstName} ${user.lastName}</strong>,</p>
          
          <p>Your account has been successfully created in the Uptimio Helpdesk system!</p>
          
          <div class="info-box">
            <h3>📋 Account Details</h3>
            <p><strong>Email:</strong> ${user.email}</p>
            <p><strong>Role:</strong> ${roleNames[user.role] || user.role}</p>
            ${temporaryPassword ? `
            <div class="credentials">
              <p><strong>⚠️ Temporary Password:</strong> ${temporaryPassword}</p>
              <p style="color: #dc2626; font-size: 14px;">Please change your password after your first login!</p>
            </div>
            ` : ''}
          </div>
          
          <div style="text-align: center;">
            <a href="${process.env.CORS_ORIGIN || 'http://localhost:3000'}/login" class="button">
              Log in to the system
            </a>
          </div>
          
          <p style="margin-top: 30px; color: #6b7280; font-size: 14px;">
            If you have any questions, feel free to contact us.
          </p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Uptimio Helpdesk. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail(user.email, subject, html);
};

// Email template for assigned ticket
export const sendTicketAssignedEmail = async (
  ticket: ITicket,
  assignedTo: IUser,
  assignedBy: IUser
): Promise<void> => {
  const subject = `Ticket #${ticket.ticketNumber} has been assigned to you`;
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #3b82f6, #2563eb); padding: 30px; text-align: center; color: white; border-radius: 10px 10px 0 0; }
        .header h1 { margin: 0; font-size: 28px; }
        .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        .ticket-box { background: white; padding: 20px; border-left: 4px solid #3b82f6; margin: 20px 0; border-radius: 5px; }
        .ticket-box h3 { margin-top: 0; color: #3b82f6; }
        .button { display: inline-block; background: #3b82f6; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>📋 New Ticket</h1>
        </div>
        <div class="content">
          <p>Dear <strong>${assignedTo.firstName} ${assignedTo.lastName}</strong>,</p>
          
          <p>A new ticket has been assigned to you for resolution.</p>
          
          <div class="ticket-box">
            <h3>Ticket #${ticket.ticketNumber}</h3>
            <p><strong>Title:</strong> ${ticket.title}</p>
            <p><strong>Description:</strong> ${ticket.description}</p>
            <p><strong>Status:</strong> ${ticket.status}</p>
            <p><strong>Category:</strong> ${ticket.category}</p>
            <p><strong>Assigned by:</strong> ${assignedBy.firstName} ${assignedBy.lastName}</p>
          </div>
          
          <div style="text-align: center;">
            <a href="${process.env.CORS_ORIGIN || 'http://localhost:3000'}/tickets/${ticket._id}" class="button">
              View Ticket
            </a>
          </div>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Uptimio Helpdesk. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail(assignedTo.email, subject, html);
};

// Email template for ticket status change
export const sendTicketStatusChangedEmail = async (
  ticket: ITicket,
  user: IUser,
  oldStatus: string,
  newStatus: string
): Promise<void> => {
  const statusNames: { [key: string]: string } = {
    'NEW': 'New',
    'OPEN': 'Open',
    'IN_PROGRESS': 'In Progress',
    'RESOLVED': 'Resolved',
    'CLOSED': 'Closed',
    'PENDING_APPROVAL': 'Pending Approval',
    'REJECTED': 'Rejected'
  };

  const subject = `Ticket #${ticket.ticketNumber} status changed`;
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #f59e0b, #d97706); padding: 30px; text-align: center; color: white; border-radius: 10px 10px 0 0; }
        .header h1 { margin: 0; font-size: 28px; }
        .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        .status-box { background: white; padding: 20px; border-left: 4px solid #f59e0b; margin: 20px 0; border-radius: 5px; }
        .status-change { display: flex; align-items: center; justify-content: center; gap: 15px; margin: 20px 0; }
        .status-badge { padding: 8px 16px; border-radius: 20px; font-weight: bold; }
        .status-old { background: #e5e7eb; color: #6b7280; }
        .status-new { background: #10b981; color: white; }
        .button { display: inline-block; background: #f59e0b; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🔄 Status Change</h1>
        </div>
        <div class="content">
          <p>Dear <strong>${user.firstName} ${user.lastName}</strong>,</p>
          
          <p>The status of your ticket has been changed.</p>
          
          <div class="status-box">
            <h3>Ticket #${ticket.ticketNumber}</h3>
            <p><strong>Title:</strong> ${ticket.title}</p>
            
            <div class="status-change">
              <span class="status-badge status-old">${statusNames[oldStatus] || oldStatus}</span>
              <span style="font-size: 24px;">→</span>
              <span class="status-badge status-new">${statusNames[newStatus] || newStatus}</span>
            </div>
          </div>
          
          <div style="text-align: center;">
            <a href="${process.env.CORS_ORIGIN || 'http://localhost:3000'}/tickets/${ticket._id}" class="button">
              View Ticket
            </a>
          </div>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Uptimio Helpdesk. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail(user.email, subject, html);
};

// Email template for new message in ticket
export const sendNewMessageEmail = async (
  ticket: ITicket,
  recipient: IUser,
  sender: IUser,
  message: string
): Promise<void> => {
  const subject = `New message in ticket #${ticket.ticketNumber}`;
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #8b5cf6, #7c3aed); padding: 30px; text-align: center; color: white; border-radius: 10px 10px 0 0; }
        .header h1 { margin: 0; font-size: 28px; }
        .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        .message-box { background: white; padding: 20px; border-left: 4px solid #8b5cf6; margin: 20px 0; border-radius: 5px; }
        .message-box h3 { margin-top: 0; color: #8b5cf6; }
        .message-content { background: #f3f4f6; padding: 15px; border-radius: 5px; margin: 15px 0; }
        .button { display: inline-block; background: #8b5cf6; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>💬 New Message</h1>
        </div>
        <div class="content">
          <p>Dear <strong>${recipient.firstName} ${recipient.lastName}</strong>,</p>
          
          <p>You have received a new message in a ticket.</p>
          
          <div class="message-box">
            <h3>Ticket #${ticket.ticketNumber}</h3>
            <p><strong>Title:</strong> ${ticket.title}</p>
            <p><strong>From:</strong> ${sender.firstName} ${sender.lastName}</p>
            
            <div class="message-content">
              <p>${message}</p>
            </div>
          </div>
          
          <div style="text-align: center;">
            <a href="${process.env.CORS_ORIGIN || 'http://localhost:3000'}/tickets/${ticket._id}" class="button">
              Reply to message
            </a>
          </div>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Uptimio Helpdesk. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail(recipient.email, subject, html);
};

// Email template for company welcome
export const sendCompanyWelcomeEmail = async (company: any): Promise<void> => {
  const subject = 'Welcome to Uptimio Helpdesk!';
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #10b981, #059669); padding: 30px; text-align: center; color: white; border-radius: 10px 10px 0 0; }
        .header h1 { margin: 0; font-size: 28px; }
        .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        .info-box { background: white; padding: 20px; border-left: 4px solid #10b981; margin: 20px 0; border-radius: 5px; }
        .info-box h3 { margin-top: 0; color: #10b981; }
        .button { display: inline-block; background: #10b981; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🎉 Welcome to Uptimio Helpdesk!</h1>
        </div>
        <div class="content">
          <p>Dear <strong>${company.name}</strong>,</p>
          
          <p>Your company has been successfully registered in the Uptimio Helpdesk system!</p>
          
          <div class="info-box">
            <h3>📋 Company Details</h3>
            <p><strong>Company Name:</strong> ${company.name}</p>
            <p><strong>Email:</strong> ${company.email}</p>
            <p><strong>Status:</strong> ${company.status}</p>
          </div>
          
          <p>You can now start creating users and managing support tickets.</p>
          
          <div style="text-align: center;">
            <a href="${process.env.CORS_ORIGIN || 'http://localhost:3000'}/login" class="button">
              Go to Helpdesk
            </a>
          </div>
          
          <p style="margin-top: 30px; color: #6b7280; font-size: 14px;">
            If you have any questions, feel free to contact us.
          </p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Uptimio Helpdesk. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail(company.email, subject, html);
};

export default {
  sendAccountCreatedEmail,
  sendTicketAssignedEmail,
  sendTicketStatusChangedEmail,
  sendNewMessageEmail,
  sendCompanyWelcomeEmail
};

