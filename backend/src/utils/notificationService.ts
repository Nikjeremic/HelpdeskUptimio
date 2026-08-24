import Notification from '../models/Notification';
import User from '../models/User';
import { io } from '../server';
import { findAgentsForCompany, idOf } from './ticketAccess';
import { UserRole, UserStatus } from '../types';

export interface NotificationData {
  recipientIds?: string[];
  recipientRole?: string;
  company?: string;
  type: 'TICKET_CREATED' | 'TICKET_APPROVED' | 'TICKET_REJECTED' | 'TICKET_ASSIGNED' | 
        'TICKET_UPDATED' | 'TICKET_RESOLVED' | 'USER_CREATED' | 'USER_UPDATED' | 
        'MESSAGE_RECEIVED' | 'APPROVAL_NEEDED';
  title: string;
  message: string;
  relatedTicket?: string;
  relatedUser?: string;
}

/**
 * Kreira i šalje notifikacije korisnicima
 */
export const sendNotification = async (data: NotificationData) => {
  try {
    let recipients: any[] = [];

    // Pronađi primaoce po ID-evima
    if (data.recipientIds && data.recipientIds.length > 0) {
      recipients = await User.find({ _id: { $in: data.recipientIds } }).select('_id role company');
    }
    // Ili po ulozi i kompaniji
    else if (data.recipientRole && data.company) {
      recipients = await User.find({
        role: data.recipientRole,
        company: data.company
      }).select('_id role company');
    }

    // Kreiraj notifikacije za svakog primaoca
    const notifications = await Promise.all(
      recipients.map(recipient =>
        Notification.create({
          recipient: recipient._id,
          recipientRole: recipient.role,
          company: recipient.company,
          type: data.type,
          title: data.title,
          message: data.message,
          relatedTicket: data.relatedTicket,
          relatedUser: data.relatedUser,
          isRead: false
        })
      )
    );

    // Emituj real-time notifikacije preko Socket.IO
    notifications.forEach(notification => {
      io.to(`user-${notification.recipient}`).emit('new-notification', {
        _id: notification._id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        relatedTicket: notification.relatedTicket,
        relatedUser: notification.relatedUser,
        isRead: notification.isRead,
        createdAt: notification.createdAt
      });
    });

    return notifications;
  } catch (error) {
    console.error('Error sending notification:', error);
    return [];
  }
};

/**
 * Notifikacija za kreiran tiket - role-based
 */
const notifyAgentsForCompany = async (
  companyId: string,
  payload: Omit<NotificationData, 'recipientIds' | 'recipientRole' | 'company'>
) => {
  const agents = await findAgentsForCompany(companyId);
  if (agents.length === 0) return;

  await sendNotification({
    ...payload,
    recipientIds: agents.map((agent) => String(agent._id))
  });
};

const notifyStaff = async (
  companyId: string,
  payload: Omit<NotificationData, 'recipientIds' | 'recipientRole' | 'company'>,
  options: { includeAgents?: boolean; excludeUserId?: string } = {}
) => {
  const recipientIds = new Set<string>();

  const superAdmins = await User.find({
    role: UserRole.SUPER_ADMIN,
    status: UserStatus.ACTIVE
  }).select('_id');
  superAdmins.forEach((user) => recipientIds.add(String(user._id)));

  const clientAdmins = await User.find({
    role: UserRole.CLIENT_ADMIN,
    company: companyId,
    status: UserStatus.ACTIVE
  }).select('_id');
  clientAdmins.forEach((user) => recipientIds.add(String(user._id)));

  if (options.includeAgents) {
    const agents = await findAgentsForCompany(companyId);
    agents.forEach((agent) => recipientIds.add(String(agent._id)));
  }

  if (options.excludeUserId) {
    recipientIds.delete(String(options.excludeUserId));
  }

  if (recipientIds.size === 0) {
    return;
  }

  await sendNotification({
    ...payload,
    recipientIds: Array.from(recipientIds)
  });
};

export const notifyTicketCreated = async (ticket: any) => {
  const creatorId = idOf(ticket.createdBy);
  const companyId = idOf(ticket.clientCompany);
  const isPending = ticket.status === 'PENDING_APPROVAL';

  await notifyStaff(
    companyId,
    {
      type: isPending ? 'APPROVAL_NEEDED' : 'TICKET_CREATED',
      title: isPending ? '🔔 New ticket pending approval' : '🎫 New ticket created',
      message: `${ticket.createdBy.firstName} ${ticket.createdBy.lastName} created ticket: "${ticket.title}"`,
      relatedTicket: String(ticket._id)
    },
    {
      includeAgents: !isPending,
      excludeUserId: creatorId
    }
  );
};

/**
 * Notifikacija za odobren tiket
 */
export const notifyTicketApproved = async (ticket: any, approvedBy: any) => {
  // Notifikuj kreatora tiketa
  await sendNotification({
    recipientIds: [String(ticket.createdBy._id || ticket.createdBy)],
    type: 'TICKET_APPROVED',
    title: '✅ Ticket approved',
    message: `Your ticket "${ticket.title}" was approved and sent to technical support`,
    relatedTicket: String(ticket._id)
  });

  await notifyStaff(idOf(ticket.clientCompany), {
    type: 'TICKET_APPROVED',
    title: '🎫 Ticket approved for work',
    message: `${approvedBy.firstName || 'Staff'} ${approvedBy.lastName || ''} approved ticket: "${ticket.title}"`.trim(),
    relatedTicket: String(ticket._id)
  }, {
    includeAgents: true,
    excludeUserId: String(approvedBy._id || approvedBy.id || approvedBy)
  });
};

/**
 * Notifikacija za odbijen tiket
 */
export const notifyTicketRejected = async (ticket: any, rejectedBy: any, reason: string) => {
  // Notifikuj kreatora tiketa
  await sendNotification({
    recipientIds: [String(ticket.createdBy._id || ticket.createdBy)],
    type: 'TICKET_REJECTED',
    title: '❌ Ticket rejected',
    message: `Your ticket "${ticket.title}" was rejected. Reason: ${reason}`,
    relatedTicket: String(ticket._id)
  });
};

/**
 * Notifikacija za dodeljen tiket
 */
export const notifyTicketAssigned = async (ticket: any, assignedTo: any) => {
  // Notifikuj korisnika kojem je tiket dodeljen
  await sendNotification({
    recipientIds: [String(assignedTo._id || assignedTo)],
    type: 'TICKET_ASSIGNED',
    title: '📌 Ticket assigned to you',
    message: `Ticket "${ticket.title}" (${ticket.ticketNumber}) has been assigned to you`,
    relatedTicket: String(ticket._id)
  });
};

/**
 * Notifikacija za rešen tiket
 */
export const notifyTicketResolved = async (ticket: any) => {
  // Notifikuj kreatora tiketa
  await sendNotification({
    recipientIds: [String(ticket.createdBy._id || ticket.createdBy)],
    type: 'TICKET_RESOLVED',
    title: '✅ Ticket resolved',
    message: `Your ticket "${ticket.title}" has been marked as resolved`,
    relatedTicket: String(ticket._id)
  });
};

/**
 * Notifikacija za novu poruku u tiketu
 */
export const notifyNewMessage = async (ticket: any, sender: any, message: string) => {
  const recipientIds: string[] = [];

  // Notifikuj kreatora (ako nije on poslao)
  if (String(ticket.createdBy._id || ticket.createdBy) !== String(sender._id)) {
    recipientIds.push(String(ticket.createdBy._id || ticket.createdBy));
  }

  // Notifikuj dodeljenog agenta (ako postoji i ako nije on poslao)
  if (ticket.assignedTo && String(ticket.assignedTo._id || ticket.assignedTo) !== String(sender._id)) {
    recipientIds.push(String(ticket.assignedTo._id || ticket.assignedTo));
  }

  if (recipientIds.length > 0) {
    await sendNotification({
      recipientIds,
      type: 'MESSAGE_RECEIVED',
      title: '💬 New message',
      message: `${sender.firstName} ${sender.lastName}: ${message.substring(0, 50)}...`,
      relatedTicket: String(ticket._id)
    });
  }
};

/**
 * Notifikacija za kreiranog korisnika
 */
export const notifyUserCreated = async (newUser: any, createdBy: any) => {
  // Notifikuj novog korisnika
  await sendNotification({
    recipientIds: [String(newUser._id)],
    type: 'USER_CREATED',
    title: '👋 Welcome!',
    message: `Your account has been created. You can sign in with your email.`,
    relatedUser: String(newUser._id)
  });

  // Notifikuj CLIENT_ADMIN-e kompanije
  if (createdBy.role !== 'CLIENT_ADMIN') {
    await sendNotification({
      recipientRole: 'CLIENT_ADMIN',
      company: idOf(newUser.company),
      type: 'USER_CREATED',
      title: '👤 New user',
      message: `User ${newUser.firstName} ${newUser.lastName} was added to the company`,
      relatedUser: String(newUser._id)
    });
  }
};




