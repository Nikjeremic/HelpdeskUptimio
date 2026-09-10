import { Response } from 'express';
import Ticket from '../models/Ticket';
import ChatMessage from '../models/ChatMessage';
import { TicketStatus, UserRole, UserStatus } from '../types';
import { notifyTicketCreated, notifyTicketApproved, notifyTicketRejected, notifyTicketAssigned, notifyTicketResolved } from '../utils/notificationService';
import { logActivity, getTicketActivities } from '../utils/activityLogger';
import { ActivityType } from '../models/TicketActivity';
import { createAutoTimeEntry } from '../utils/timeTracker';
import { sendTicketAssignedEmail, sendTicketStatusChangedEmail, sendNewMessageEmail } from '../utils/emailService';
import User from '../models/User';
import Company from '../models/Company';
import { saveChatAttachment } from '../utils/imageStorage';
import { provisionCompanyUploads } from '../utils/companyUploads';
import { computeSupportUsage, findActiveSupportDeal } from '../utils/supportDealHours';
import {
  UNAPPROVED_STATUSES,
  agentSeesCompany,
  canAccessTicket,
  getAccessibleTicket,
  idOf,
  userIdOf
} from '../utils/ticketAccess';
import { deleteTicketsByIds, purgeOrphanedTickets } from '../utils/ticketPortability';

const assignedLabelOf = (ticket: any): string => {
  const assigned = ticket?.assignedTo;
  if (assigned && assigned.firstName) {
    return `${assigned.firstName} ${assigned.lastName}`.trim();
  }
  return 'Not assigned yet';
};

const sendStatusChangeEmails = async (
  ticket: any,
  oldStatus: string,
  newStatus: string,
  actor: any,
  reason?: string
): Promise<void> => {
  try {
    const populated = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email notifyEmail')
      .populate('assignedTo', 'firstName lastName email notifyEmail')
      .populate('clientCompany', 'name');

    if (!populated) {
      return;
    }

    const actorId = userIdOf(actor);
    const actorName = `${actor.firstName || ''} ${actor.lastName || ''}`.trim() || 'Helpdesk staff';
    const extras = {
      assignedLabel: assignedLabelOf(populated),
      changedByName: actorName,
      reason
    };

    const recipients = new Map<string, any>();
    const addRecipient = (user: any) => {
      const id = idOf(user);
      if (id && id !== actorId && user?.email) {
        recipients.set(id, user);
      }
    };

    addRecipient(populated.createdBy);
    addRecipient(populated.assignedTo);

    const superAdmins = await User.find({
      role: UserRole.SUPER_ADMIN,
      status: UserStatus.ACTIVE
    }).select('firstName lastName email notifyEmail');
    superAdmins.forEach(addRecipient);

    const clientAdmins = await User.find({
      role: UserRole.CLIENT_ADMIN,
      company: idOf(populated.clientCompany),
      status: UserStatus.ACTIVE
    }).select('firstName lastName email notifyEmail');
    clientAdmins.forEach(addRecipient);

    for (const recipient of recipients.values()) {
      await sendTicketStatusChangedEmail(
        populated,
        recipient,
        oldStatus,
        newStatus,
        extras
      );
    }
  } catch (emailError) {
    console.error('❌ Error sending status email:', emailError);
  }
};

export const createTicket = async (req: any, res: Response) => {
  try {
    const { title, description, category, clientCompany: requestedCompanyId } = req.body;

    let clientCompanyId = idOf(req.user.company);
    if (req.user.role === UserRole.SUPER_ADMIN) {
      if (!requestedCompanyId) {
        return res.status(400).json({ message: 'Select a company for this ticket' });
      }
      const company = await Company.findById(requestedCompanyId);
      if (!company) {
        return res.status(400).json({ message: 'Company not found' });
      }
      clientCompanyId = idOf(company._id);
    } else if (req.user.role === UserRole.AGENT && requestedCompanyId) {
      if (!agentSeesCompany(req.user, requestedCompanyId)) {
        return res.status(403).json({ message: 'You cannot create tickets for this company' });
      }
      clientCompanyId = idOf(requestedCompanyId);
    }

    if (!clientCompanyId) {
      return res.status(400).json({ message: 'Company is required' });
    }

    // Generisanje ticket broja
    const count = await Ticket.countDocuments();
    const ticketNumber = `TKT-${String(count + 1).padStart(6, '0')}`;

    const ticketData = {
      title,
      description,
      category,
      ticketNumber,
      createdBy: req.user.id,
      clientCompany: clientCompanyId,
      // END_USER tiketi čekaju odobrenje CLIENT_ADMIN-a. Staff kreira odmah NEW.
      status: [UserRole.CLIENT_ADMIN, UserRole.SUPER_ADMIN, UserRole.AGENT].includes(req.user.role)
        ? TicketStatus.NEW
        : TicketStatus.PENDING_APPROVAL
    };

    const ticket = await Ticket.create(ticketData);
    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email role')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    // Pošalji notifikacije
    await notifyTicketCreated(populatedTicket);

    // Loguj aktivnost - CREATED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.CREATED,
      performedBy: req.user.id,
      details: {
        newStatus: ticketData.status,
        note: 'Ticket created'
      }
    });

    res.status(201).json({ success: true, ticket: populatedTicket });
  } catch (error: any) {
    res.status(500).json({ message: 'Error creating ticket', error: error.message });
  }
};

export const getTickets = async (req: any, res: Response) => {
  try {
    const { status, category, assignedTo } = req.query;
    const filter: any = {};

    // Filtriranje po ulozi
    if (req.user.role === 'END_USER') {
      // END_USER vidi samo svoje tikete
      filter.createdBy = req.user.id;
    } else if (req.user.role === 'CLIENT_ADMIN') {
      // CLIENT_ADMIN vidi SVE tikete svoje kompanije (uključujući PENDING_APPROVAL)
      filter.clientCompany = req.user.company;
    } else if (req.user.role === 'AGENT') {
      if (req.user.canViewAllCompanies) {
        // all companies
      } else if (Array.isArray(req.user.allowedCompanies) && req.user.allowedCompanies.length > 0) {
        filter.clientCompany = { $in: req.user.allowedCompanies };
      } else if (req.user.company) {
        filter.clientCompany = req.user.company;
      }
    } else if (req.user.role === 'SUPER_ADMIN') {
      // SUPER_ADMIN vidi sve tikete svih kompanija
    }

    if (status) {
      if (req.user.role === UserRole.AGENT && UNAPPROVED_STATUSES.includes(status as TicketStatus)) {
        filter.status = { $in: [] };
      } else {
        filter.status = status;
      }
    } else if (req.user.role === UserRole.AGENT) {
      filter.status = { $nin: UNAPPROVED_STATUSES };
    }
    if (category) filter.category = category;
    if (assignedTo) filter.assignedTo = assignedTo;

    const tickets = await Ticket.find(filter)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: tickets.length, tickets });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching ticket', error: error.message });
  }
};

export const getTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email avatar')
      .populate('clientCompany', 'name type email')
      .populate('assignedTo', 'firstName lastName email avatar')
      .populate('statusHistory.changedBy', 'firstName lastName email');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    if (!canAccessTicket(req.user, ticket)) {
      return res.status(403).json({ message: 'You do not have access to this ticket' });
    }

    const companyId = idOf(ticket.clientCompany);
    const supportDeal = companyId ? await findActiveSupportDeal(companyId) : null;
    const supportUsage = supportDeal
      ? {
          ...(await computeSupportUsage(supportDeal)),
          dealId: String(supportDeal._id),
          dealName: supportDeal.name
        }
      : null;

    res.status(200).json({
      success: true,
      ticket: {
        ...ticket.toObject(),
        supportUsage
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching ticket', error: error.message });
  }
};

export const updateTicket = async (req: any, res: Response) => {
  try {
    // Prvo učitaj stari tiket da vidimo šta se promenilo
    const oldTicket = await Ticket.findById(req.params.id);
    if (!oldTicket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    if (!canAccessTicket(req.user, oldTicket)) {
      return res.status(403).json({ message: 'You do not have access to this ticket' });
    }

    if (
      req.user.role === UserRole.AGENT &&
      req.body.status &&
      UNAPPROVED_STATUSES.includes(req.body.status)
    ) {
      return res.status(403).json({
        message: 'An agent cannot set status PENDING_APPROVAL or REJECTED'
      });
    }

    const oldStatus = oldTicket.status;

    // Ažuriraj tiket
    const ticket = await Ticket.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    )
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Ako se status promenio, loguj aktivnost
    if (req.body.status && oldStatus !== req.body.status) {
      await logActivity({
        ticketId: ticket._id,
        activityType: ActivityType.STATUS_CHANGED,
        performedBy: req.user.id,
        details: {
          oldStatus: oldStatus,
          newStatus: req.body.status,
          note: `Status changed: ${oldStatus} → ${req.body.status}`
        }
      });

      // Ako je status promenjen na CLOSED ili RESOLVED, kreiraj time entry
      if (req.body.status === TicketStatus.CLOSED || req.body.status === TicketStatus.RESOLVED) {
        await createAutoTimeEntry(ticket._id, req.user.id);
      }

      // Pošalji email o promeni statusa
      await sendStatusChangeEmails(ticket, oldStatus, req.body.status, req.user);
    }

    res.status(200).json({ success: true, ticket });
  } catch (error: any) {
    res.status(500).json({ message: 'Error updating ticket', error: error.message });
  }
};

export const deleteTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    if (!canAccessTicket(req.user, ticket)) {
      return res.status(403).json({ message: 'You do not have access to this ticket' });
    }

    if (
      req.user.role === UserRole.CLIENT_ADMIN &&
      idOf(ticket.clientCompany) !== idOf(req.user.company)
    ) {
      return res.status(403).json({ message: 'You can only delete tickets in your company' });
    }

    await deleteTicketsByIds([ticket._id]);

    res.status(200).json({ success: true, message: 'Ticket deleted' });
  } catch (error: any) {
    res.status(500).json({ message: 'Error deleting ticket', error: error.message });
  }
};

export const purgeOrphanedTicketsHandler = async (req: any, res: Response) => {
  try {
    const deleted = await purgeOrphanedTickets();
    res.status(200).json({
      success: true,
      deleted,
      message: deleted > 0
        ? `Deleted ${deleted} tickets that belonged to removed companies`
        : 'No orphaned tickets found'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error cleaning orphaned tickets', error: error.message });
  }
};

export const getTicketMessages = async (req: any, res: Response) => {
  try {
    const ticket = await getAccessibleTicket(req.user, req.params.id, res);
    if (!ticket) return;

    const messages = await ChatMessage.find({ ticket: req.params.id })
      .populate('sender', 'firstName lastName email avatar')
      .sort({ createdAt: 1 });

    res.status(200).json({ success: true, count: messages.length, messages });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching messages', error: error.message });
  }
};

export const getTicketActivity = async (req: any, res: Response) => {
  try {
    const ticket = await getAccessibleTicket(req.user, req.params.id, res);
    if (!ticket) return;

    const activities = await getTicketActivities(req.params.id);
    res.status(200).json({ success: true, activities });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching ticket activity', error: error.message });
  }
};

export const sendMessage = async (req: any, res: Response) => {
  try {
    const { message, attachments } = req.body;
    const text = typeof message === 'string' ? message.trim() : '';
    const incomingAttachments = Array.isArray(attachments) ? attachments.filter((item) => typeof item === 'string') : [];

    if (!text && incomingAttachments.length === 0) {
      return res.status(400).json({ message: 'Message cannot be empty' });
    }

    const ticket = await getAccessibleTicket(req.user, req.params.id, res);
    if (!ticket) return;

    if (
      req.user.role === UserRole.END_USER &&
      (UNAPPROVED_STATUSES.includes(ticket.status) ||
        ticket.status === TicketStatus.RESOLVED ||
        ticket.status === TicketStatus.CLOSED)
    ) {
      return res.status(403).json({
        message: 'You cannot send messages on a ticket in this status'
      });
    }

    let storedAttachments: string[] = [];
    if (incomingAttachments.length > 0) {
      const company = await Company.findById(ticket.clientCompany);
      if (!company) {
        return res.status(400).json({ message: 'Company not found' });
      }
      const slug = await provisionCompanyUploads(company);
      storedAttachments = incomingAttachments.map((dataUrl: string) => saveChatAttachment(slug, dataUrl));
    }

    const chatMessage = await ChatMessage.create({
      ticket: req.params.id,
      sender: req.user.id,
      message: text || (storedAttachments.length ? 'Attachment' : ''),
      messageType: storedAttachments.length ? 'FILE' : 'TEXT',
      attachments: storedAttachments
    });

    const populatedMessage = await ChatMessage.findById(chatMessage._id)
      .populate('sender', 'firstName lastName email avatar');

    // Loguj aktivnost - MESSAGE_SENT
    await logActivity({
      ticketId: req.params.id,
      activityType: ActivityType.MESSAGE_SENT,
      performedBy: req.user.id,
      details: {
        message: (text || 'Attachment').substring(0, 100)
      }
    });

    // Pošalji email relevantnim korisnicima (osim pošiljaocu)
    try {
      const ticketWithDetails = await Ticket.findById(req.params.id)
        .populate('createdBy', 'firstName lastName email')
        .populate('assignedTo', 'firstName lastName email');
      
      const sender = await User.findById(req.user.id);
      
      if (ticketWithDetails && sender) {
        // Pošalji korisniku koji je kreirao tiket (ako nije on poslao poruku)
        if (ticketWithDetails.createdBy && ticketWithDetails.createdBy._id.toString() !== req.user.id) {
          await sendNewMessageEmail(
            ticketWithDetails,
            ticketWithDetails.createdBy as any,
            sender,
            text || 'A new attachment was added to the ticket'
          );
          console.log(`📧 Email o novoj poruci poslat: ${(ticketWithDetails.createdBy as any).email}`);
        }
        
        // Pošalji agentu koji je assigned na tiket (ako nije on poslao poruku)
        if (ticketWithDetails.assignedTo && ticketWithDetails.assignedTo._id.toString() !== req.user.id) {
          await sendNewMessageEmail(
            ticketWithDetails,
            ticketWithDetails.assignedTo as any,
            sender,
            text || 'A new attachment was added to the ticket'
          );
          console.log(`📧 Email o novoj poruci poslat: ${(ticketWithDetails.assignedTo as any).email}`);
        }
      }
    } catch (emailError) {
      console.error('❌ Error sending email:', emailError);
    }

    res.status(201).json({ success: true, message: populatedMessage });
  } catch (error: any) {
    res.status(500).json({ message: 'Error sending message', error: error.message });
  }
};

// Approve ticket - samo CLIENT_ADMIN može
export const approveTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id).populate('clientCompany');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // CLIENT_ADMIN može odobravati samo tikete SVOJE kompanije
    if (req.user.role === UserRole.CLIENT_ADMIN) {
      if (idOf(ticket.clientCompany) !== idOf(req.user.company)) {
        return res.status(403).json({ 
          message: 'You can only approve tickets in your company' 
        });
      }
    }

    // Proveri da li je tiket u PENDING_APPROVAL statusu
    if (ticket.status !== TicketStatus.PENDING_APPROVAL) {
      return res.status(400).json({ 
        message: 'Only tickets with PENDING_APPROVAL status can be approved' 
      });
    }

    // Odobri tiket - prebaci u NEW status
    ticket.status = TicketStatus.NEW;
    ticket.approvedBy = req.user.id;
    ticket.approvedAt = new Date();
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email')
      .populate('approvedBy', 'firstName lastName email');

    // Loguj aktivnost - APPROVED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.APPROVED,
      performedBy: req.user.id,
      details: {
        oldStatus: TicketStatus.PENDING_APPROVAL,
        newStatus: TicketStatus.NEW,
        note: 'Ticket approved'
      }
    });

    // Pošalji notifikacije i email
    await notifyTicketApproved(populatedTicket, req.user);
    await sendStatusChangeEmails(
      populatedTicket,
      TicketStatus.PENDING_APPROVAL,
      TicketStatus.NEW,
      req.user
    );

    res.status(200).json({ 
      success: true, 
      message: 'Ticket approved and available to agents',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error approving ticket', error: error.message });
  }
};

// Reject ticket - samo CLIENT_ADMIN može
export const rejectTicket = async (req: any, res: Response) => {
  try {
    const { reason } = req.body;
    const ticket = await Ticket.findById(req.params.id).populate('clientCompany');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // CLIENT_ADMIN može odbijati samo tikete SVOJE kompanije
    if (req.user.role === UserRole.CLIENT_ADMIN) {
      if (idOf(ticket.clientCompany) !== idOf(req.user.company)) {
        return res.status(403).json({ 
          message: 'You can only reject tickets in your company' 
        });
      }
    }

    // Proveri da li je tiket u PENDING_APPROVAL statusu
    if (ticket.status !== TicketStatus.PENDING_APPROVAL) {
      return res.status(400).json({ 
        message: 'Only tickets with PENDING_APPROVAL status can be rejected' 
      });
    }

    // Odbij tiket
    ticket.status = TicketStatus.REJECTED;
    ticket.rejectedBy = req.user.id;
    ticket.rejectedAt = new Date();
    ticket.rejectionReason = reason || 'Ticket rejected';
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('rejectedBy', 'firstName lastName email');

    // Loguj aktivnost - REJECTED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.REJECTED,
      performedBy: req.user.id,
      details: {
        oldStatus: TicketStatus.PENDING_APPROVAL,
        newStatus: TicketStatus.REJECTED,
        note: `Ticket rejected. Reason: ${reason || 'No reason provided'}`
      }
    });

    // Pošalji notifikacije i email
    await notifyTicketRejected(populatedTicket, req.user, ticket.rejectionReason || 'Ticket rejected');
    await sendStatusChangeEmails(
      populatedTicket,
      TicketStatus.PENDING_APPROVAL,
      TicketStatus.REJECTED,
      req.user,
      ticket.rejectionReason
    );

    res.status(200).json({ 
      success: true, 
      message: 'Ticket rejected',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error rejecting ticket', error: error.message });
  }
};

// End User može da zatvori svoj tiket
export const closeTicketAsEndUser = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Proveri da li je korisnik kreator tiketa
    if (ticket.createdBy._id.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'You can only close your own tickets' });
    }

    // End User može da zatvori tiket samo ako nije već zatvoren
    if (ticket.status === TicketStatus.CLOSED) {
      return res.status(400).json({ message: 'Ticket is already closed' });
    }

    const oldStatus = ticket.status;
    ticket.status = TicketStatus.CLOSED;
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    // Loguj aktivnost - CLOSED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.CLOSED,
      performedBy: req.user.id,
      details: {
        oldStatus: oldStatus,
        newStatus: TicketStatus.CLOSED,
        note: 'Ticket closed by user'
      }
    });

    // Kreiraj time entry automatski
    await createAutoTimeEntry(ticket._id, req.user.id);

    res.status(200).json({ 
      success: true, 
      message: 'Ticket closed',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error closing ticket', error: error.message });
  }
};

// End User može da zatraži ponovno otvaranje tiketa
export const requestReopenTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Proveri da li je korisnik kreator tiketa
    if (ticket.createdBy._id.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'You can only request reopening of your own tickets' });
    }

    // End User može da zatraži ponovno otvaranje samo ako je tiket RESOLVED, REJECTED ili CLOSED
    if (ticket.status !== TicketStatus.RESOLVED && 
        ticket.status !== TicketStatus.REJECTED && 
        ticket.status !== TicketStatus.CLOSED) {
      return res.status(400).json({ 
        message: 'You can only request reopening of resolved, closed, or rejected tickets' 
      });
    }

    const oldStatus = ticket.status;
    
    // Promeni status na PENDING_APPROVAL - mora ponovo da se odobri
    ticket.status = TicketStatus.PENDING_APPROVAL;
    // Resetuj rejection polja ako postoje
    ticket.rejectedBy = undefined;
    ticket.rejectedAt = undefined;
    ticket.rejectionReason = undefined;
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    // Loguj aktivnost - REOPENED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.REOPENED,
      performedBy: req.user.id,
      details: {
        oldStatus: oldStatus,
        newStatus: TicketStatus.PENDING_APPROVAL,
        note: 'User requested ticket reopen'
      }
    });

    // TODO: Pošalji notifikaciju CLIENT_ADMIN-u da je tiket zatražio ponovno otvaranje

    res.status(200).json({ 
      success: true, 
      message: 'Reopen request sent. The ticket is pending approval.',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error requesting ticket reopen', error: error.message });
  }
};

// AGENT i SUPER_ADMIN mogu da preuzmu tiket
export const assignToSelf = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Only AGENT and SUPER_ADMIN can take a ticket
    if (req.user.role !== UserRole.AGENT && req.user.role !== UserRole.SUPER_ADMIN) {
      return res.status(403).json({ message: 'Only AGENT and SUPER_ADMIN can take a ticket' });
    }

    if (UNAPPROVED_STATUSES.includes(ticket.status as TicketStatus)) {
      return res.status(400).json({
        message: 'Ticket must be approved before it can be taken'
      });
    }

    if (
      req.user.role === UserRole.AGENT &&
      !agentSeesCompany(req.user, idOf(ticket.clientCompany))
    ) {
      return res.status(403).json({ message: "You do not have access to this company's ticket" });
    }

    // Proveri da li je tiket već dodeljen
    if (ticket.assignedTo) {
      return res.status(400).json({ 
        message: 'Ticket is already assigned. Contact the current admin.' 
      });
    }

    const oldStatus = ticket.status;
    const wasEscalated = ticket.isEscalated || false;
    
    ticket.assignedTo = req.user.id;
    
    if (ticket.status === TicketStatus.NEW) {
      ticket.status = TicketStatus.OPEN;
    }
    
    if (wasEscalated) {
      ticket.isEscalated = false;
    }
    
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email')
      .populate('statusHistory.changedBy', 'firstName lastName email');

    // Loguj aktivnost - ASSIGNED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.ASSIGNED,
      performedBy: req.user.id,
      details: {
        assignedTo: req.user.id,
        note: 'Ticket taken',
        wasEscalated: wasEscalated
      }
    });

    // Ako je bio eskaliran, loguj ESCALATION_APPROVED
    if (wasEscalated && oldStatus !== ticket.status) {
      await logActivity({
        ticketId: ticket._id,
        activityType: ActivityType.ESCALATION_APPROVED,
        performedBy: req.user.id,
        details: {
          oldStatus: oldStatus,
          newStatus: ticket.status,
          note: 'Escalation approved'
        }
      });
    }

    // Pošalji email korisniku koji je kreirao tiket
    try {
      if (populatedTicket && populatedTicket.createdBy) {
        const ticketCreator = await User.findById(populatedTicket.createdBy._id);
        const assignedAgent = await User.findById(req.user.id);
        
        if (ticketCreator && assignedAgent) {
          await sendTicketAssignedEmail(
            populatedTicket,
            ticketCreator, // Korisnik koji prima email
            assignedAgent // Agent koji je preuzeo tiket
          );
          console.log(`📧 Email poslat korisniku: ${ticketCreator.email}`);
        }
      }
    } catch (emailError) {
      console.error('❌ Error sending email:', emailError);
    }

    res.status(200).json({ 
      success: true, 
      message: 'Ticket taken successfully',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching ticket', error: error.message });
  }
};

// AGENT eskalira tiket ka SUPER_ADMIN-u (uklanja assignedTo)
export const escalateTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Samo AGENT može da eskalira tiket koji je preuzeo
    if (req.user.role !== UserRole.AGENT) {
      return res.status(403).json({ message: 'Only AGENT can escalate tickets' });
    }

    if (!ticket.assignedTo || idOf(ticket.assignedTo) !== userIdOf(req.user)) {
      return res.status(400).json({
        message: 'You can only escalate a ticket you have taken'
      });
    }

    // Ukloni assignedTo da SUPER_ADMIN može da preuzme
    ticket.assignedTo = undefined;
    // Označi da je tiket eskaliran
    ticket.isEscalated = true;
    ticket.escalatedAt = new Date();
    ticket.escalatedBy = req.user.id;
    await ticket.save();

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email')
      .populate('statusHistory.changedBy', 'firstName lastName email');

    // Loguj aktivnost - ESCALATED
    await logActivity({
      ticketId: ticket._id,
      activityType: ActivityType.ESCALATED,
      performedBy: req.user.id,
      details: {
        note: 'Ticket escalated to SUPER_ADMIN'
      }
    });

    // TODO: Pošalji notifikaciju SUPER_ADMIN-ima da je tiket eskaliran

    res.status(200).json({ 
      success: true, 
      message: 'Ticket escalated to SUPER_ADMIN. Wait for one of them to take the ticket.',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error escalating ticket', error: error.message });
  }
}; 