import Notification from '../models/Notification';
import User from '../models/User';
import { io } from '../server';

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
    throw error;
  }
};

/**
 * Notifikacija za kreiran tiket - role-based
 */
export const notifyTicketCreated = async (ticket: any) => {
  const creatorRole = ticket.createdBy.role;

  // Ako END_USER kreira tiket → Notifikuj CLIENT_ADMIN-e
  if (creatorRole === 'END_USER') {
    await sendNotification({
      recipientRole: 'CLIENT_ADMIN',
      company: String(ticket.clientCompany._id || ticket.clientCompany),
      type: 'APPROVAL_NEEDED',
      title: '🔔 Novi tiket čeka odobrenje',
      message: `${ticket.createdBy.firstName} ${ticket.createdBy.lastName} je kreirao tiket: "${ticket.title}"`,
      relatedTicket: String(ticket._id)
    });
  }

  // Notifikuj i AGENT-e da imaju novi tiket
  await sendNotification({
    recipientRole: 'AGENT',
    company: String(ticket.clientCompany._id || ticket.clientCompany),
    type: 'TICKET_CREATED',
    title: '🎫 Novi tiket kreiran',
    message: `Tiket "${ticket.title}" (${ticket.ticketNumber})`,
    relatedTicket: String(ticket._id)
  });
};

/**
 * Notifikacija za odobren tiket
 */
export const notifyTicketApproved = async (ticket: any, approvedBy: any) => {
  // Notifikuj kreatora tiketa
  await sendNotification({
    recipientIds: [String(ticket.createdBy._id || ticket.createdBy)],
    type: 'TICKET_APPROVED',
    title: '✅ Tiket odobren',
    message: `Vaš tiket "${ticket.title}" je odobren i prosleđen tehničkoj podršci`,
    relatedTicket: String(ticket._id)
  });

  // Notifikuj AGENT-e da imaju novi odobren tiket
  await sendNotification({
    recipientRole: 'AGENT',
    company: String(ticket.clientCompany._id || ticket.clientCompany),
    type: 'TICKET_APPROVED',
    title: '🎫 Tiket odobren za rad',
    message: `CLIENT_ADMIN je odobrio tiket: "${ticket.title}"`,
    relatedTicket: String(ticket._id)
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
    title: '❌ Tiket odbijen',
    message: `Vaš tiket "${ticket.title}" je odbijen. Razlog: ${reason}`,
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
    title: '📌 Tiket vam je dodeljen',
    message: `Tiket "${ticket.title}" (${ticket.ticketNumber}) vam je dodeljen`,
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
    title: '✅ Tiket rešen',
    message: `Vaš tiket "${ticket.title}" je označen kao rešen`,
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
      title: '💬 Nova poruka',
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
    title: '👋 Dobrodošli!',
    message: `Vaš nalog je kreiran. Možete se prijaviti sa svojim email-om.`,
    relatedUser: String(newUser._id)
  });

  // Notifikuj CLIENT_ADMIN-e kompanije
  if (createdBy.role !== 'CLIENT_ADMIN') {
    await sendNotification({
      recipientRole: 'CLIENT_ADMIN',
      company: String(newUser.company),
      type: 'USER_CREATED',
      title: '👤 Novi korisnik',
      message: `Korisnik ${newUser.firstName} ${newUser.lastName} je dodat u kompaniju`,
      relatedUser: String(newUser._id)
    });
  }
};




