import Ticket from '../models/Ticket';
import ChatMessage from '../models/ChatMessage';
import TicketActivity, { ActivityType } from '../models/TicketActivity';
import TimeEntry from '../models/TimeEntry';
import Notification from '../models/Notification';
import User from '../models/User';
import Company from '../models/Company';
import { TicketCategory, TicketStatus } from '../types';

const MAX_IMPORT_TICKETS = 2000;

const emailOf = (user: any): string | undefined => {
  const email = user?.email;
  return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : undefined;
};

const nameOf = (user: any): string | undefined => {
  const name = `${user?.firstName || ''} ${user?.lastName || ''}`.trim();
  return name || undefined;
};

export const countCompanyTickets = async (companyId: string): Promise<number> => {
  return Ticket.countDocuments({ clientCompany: companyId });
};

export const deleteTicketsByIds = async (ticketIds: any[]): Promise<number> => {
  if (ticketIds.length === 0) {
    return 0;
  }

  await ChatMessage.deleteMany({ ticket: { $in: ticketIds } });
  await TicketActivity.deleteMany({ ticket: { $in: ticketIds } });
  await TimeEntry.deleteMany({ ticket: { $in: ticketIds } });
  await Notification.deleteMany({ relatedTicket: { $in: ticketIds } });
  await Ticket.deleteMany({ _id: { $in: ticketIds } });

  return ticketIds.length;
};

export const deleteCompanyTicketData = async (companyId: string): Promise<number> => {
  const tickets = await Ticket.find({ clientCompany: companyId }).select('_id');
  return deleteTicketsByIds(tickets.map((ticket) => ticket._id));
};

export const findOrphanedTicketIds = async (): Promise<any[]> => {
  const companyIds = await Company.find().distinct('_id');
  const orphans = await Ticket.find({
    $or: [
      { clientCompany: { $exists: false } },
      { clientCompany: null },
      { clientCompany: { $nin: companyIds } }
    ]
  }).select('_id ticketNumber');

  return orphans.map((ticket) => ticket._id);
};

export const purgeOrphanedTickets = async (): Promise<number> => {
  const orphanIds = await findOrphanedTicketIds();
  return deleteTicketsByIds(orphanIds);
};

const allocateTicketNumber = async (preferred?: string): Promise<string> => {
  if (preferred && !(await Ticket.exists({ ticketNumber: preferred }))) {
    return preferred;
  }

  let sequence = await Ticket.countDocuments();
  let candidate = '';

  do {
    sequence += 1;
    candidate = `TKT-${String(sequence).padStart(6, '0')}`;
  } while (await Ticket.exists({ ticketNumber: candidate }));

  return candidate;
};

export const buildCompanyTicketExport = async (company: { _id: any; name: string; email: string }) => {
  const tickets = await Ticket.find({ clientCompany: company._id })
    .populate('createdBy', 'firstName lastName email')
    .populate('assignedTo', 'firstName lastName email')
    .populate('approvedBy', 'firstName lastName email')
    .populate('rejectedBy', 'firstName lastName email')
    .populate('escalatedBy', 'firstName lastName email')
    .populate('statusHistory.changedBy', 'firstName lastName email')
    .sort({ createdAt: 1 })
    .lean();

  const ticketIds = tickets.map((ticket) => ticket._id);
  const messages = await ChatMessage.find({ ticket: { $in: ticketIds } })
    .populate('sender', 'firstName lastName email')
    .sort({ createdAt: 1 })
    .lean();

  const messagesByTicket = new Map<string, any[]>();
  messages.forEach((message) => {
    const key = String(message.ticket);
    const list = messagesByTicket.get(key) || [];
    list.push({
      message: message.message || '',
      messageType: message.messageType || 'TEXT',
      attachments: message.attachments || [],
      senderEmail: emailOf(message.sender),
      senderName: nameOf(message.sender),
      createdAt: message.createdAt
    });
    messagesByTicket.set(key, list);
  });

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    company: {
      name: company.name,
      email: company.email
    },
    tickets: tickets.map((ticket) => ({
      ticketNumber: ticket.ticketNumber,
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
      status: ticket.status,
      tags: ticket.tags || [],
      dueDate: ticket.dueDate || null,
      resolvedAt: ticket.resolvedAt || null,
      closedAt: ticket.closedAt || null,
      isEscalated: !!ticket.isEscalated,
      escalatedAt: ticket.escalatedAt || null,
      rejectionReason: ticket.rejectionReason || null,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      createdByEmail: emailOf(ticket.createdBy),
      createdByName: nameOf(ticket.createdBy),
      assignedToEmail: emailOf(ticket.assignedTo),
      assignedToName: nameOf(ticket.assignedTo),
      approvedByEmail: emailOf(ticket.approvedBy),
      rejectedByEmail: emailOf(ticket.rejectedBy),
      escalatedByEmail: emailOf(ticket.escalatedBy),
      statusHistory: (ticket.statusHistory || []).map((entry: any) => ({
        status: entry.status,
        changedAt: entry.changedAt,
        note: entry.note,
        changedByEmail: emailOf(entry.changedBy)
      })),
      messages: messagesByTicket.get(String(ticket._id)) || []
    }))
  };
};

const isValidStatus = (value: unknown): value is TicketStatus => {
  return typeof value === 'string' && Object.values(TicketStatus).includes(value as TicketStatus);
};

const isValidCategory = (value: unknown): value is TicketCategory => {
  return typeof value === 'string' && Object.values(TicketCategory).includes(value as TicketCategory);
};

export const importCompanyTickets = async (params: {
  companyId: string;
  actorId: string;
  payload: any;
}): Promise<{ imported: number; skipped: number; messagesImported: number }> => {
  const tickets = Array.isArray(params.payload?.tickets)
    ? params.payload.tickets
    : Array.isArray(params.payload)
      ? params.payload
      : null;

  if (!tickets) {
    throw new Error('Invalid import file. Expected a JSON object with a tickets array.');
  }

  if (tickets.length > MAX_IMPORT_TICKETS) {
    throw new Error(`Import is limited to ${MAX_IMPORT_TICKETS} tickets per file`);
  }

  const users = await User.find().select('email firstName lastName company');
  const usersByEmail = new Map<string, any>();
  users.forEach((user) => {
    const email = emailOf(user);
    if (email && !usersByEmail.has(email)) {
      usersByEmail.set(email, user);
    }
  });

  const resolveUser = (email?: string) => {
    if (!email) {
      return undefined;
    }
    return usersByEmail.get(email.trim().toLowerCase());
  };

  let imported = 0;
  let skipped = 0;
  let messagesImported = 0;

  for (const raw of tickets) {
    const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
    const description = typeof raw?.description === 'string' ? raw.description.trim() : '';

    if (!title || !description) {
      skipped += 1;
      continue;
    }

    const createdBy = resolveUser(raw.createdByEmail) || { _id: params.actorId };
    const assignedTo = resolveUser(raw.assignedToEmail);
    const approvedBy = resolveUser(raw.approvedByEmail);
    const rejectedBy = resolveUser(raw.rejectedByEmail);
    const escalatedBy = resolveUser(raw.escalatedByEmail);
    const ticketNumber = await allocateTicketNumber(
      typeof raw.ticketNumber === 'string' ? raw.ticketNumber.trim() : undefined
    );

    const status = isValidStatus(raw.status) ? raw.status : TicketStatus.NEW;
    const category = isValidCategory(raw.category) ? raw.category : TicketCategory.GENERAL_INQUIRY;
    const statusHistory = Array.isArray(raw.statusHistory)
      ? raw.statusHistory
          .filter((entry: any) => isValidStatus(entry?.status))
          .map((entry: any) => ({
            status: entry.status,
            changedBy: resolveUser(entry.changedByEmail)?._id || createdBy._id,
            changedAt: entry.changedAt ? new Date(entry.changedAt) : new Date(),
            note: typeof entry.note === 'string' ? entry.note : undefined
          }))
      : [];

    const ticket = await Ticket.create({
      ticketNumber,
      title,
      description,
      category,
      status,
      clientCompany: params.companyId,
      createdBy: createdBy._id,
      assignedTo: assignedTo?._id,
      approvedBy: approvedBy?._id,
      rejectedBy: rejectedBy?._id,
      rejectionReason: typeof raw.rejectionReason === 'string' ? raw.rejectionReason : undefined,
      isEscalated: !!raw.isEscalated,
      escalatedAt: raw.escalatedAt ? new Date(raw.escalatedAt) : undefined,
      escalatedBy: escalatedBy?._id,
      tags: Array.isArray(raw.tags) ? raw.tags.filter((tag: unknown) => typeof tag === 'string') : [],
      dueDate: raw.dueDate ? new Date(raw.dueDate) : undefined,
      resolvedAt: raw.resolvedAt ? new Date(raw.resolvedAt) : undefined,
      closedAt: raw.closedAt ? new Date(raw.closedAt) : undefined,
      statusHistory,
      createdAt: raw.createdAt ? new Date(raw.createdAt) : undefined,
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt) : undefined
    });

    await TicketActivity.create({
      ticket: ticket._id,
      activityType: ActivityType.CREATED,
      performedBy: params.actorId,
      details: { note: 'Imported ticket' }
    });

    const incomingMessages = Array.isArray(raw.messages) ? raw.messages : [];
    for (const message of incomingMessages) {
      const text = typeof message?.message === 'string' ? message.message : '';
      const attachments = Array.isArray(message?.attachments)
        ? message.attachments.filter((item: unknown) => typeof item === 'string')
        : [];

      if (!text && attachments.length === 0) {
        continue;
      }

      const sender = resolveUser(message.senderEmail) || createdBy;
      await ChatMessage.create({
        ticket: ticket._id,
        sender: sender._id,
        message: text,
        messageType: message.messageType === 'FILE' || message.messageType === 'SYSTEM' ? message.messageType : 'TEXT',
        attachments,
        createdAt: message.createdAt ? new Date(message.createdAt) : undefined
      });
      messagesImported += 1;
    }

    imported += 1;
  }

  return { imported, skipped, messagesImported };
};

export { MAX_IMPORT_TICKETS };
