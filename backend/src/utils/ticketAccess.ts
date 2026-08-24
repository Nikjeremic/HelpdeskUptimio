import { Response } from 'express';
import Ticket from '../models/Ticket';
import User from '../models/User';
import { TicketStatus, UserRole, UserStatus } from '../types';

export const UNAPPROVED_STATUSES: TicketStatus[] = [
  TicketStatus.PENDING_APPROVAL,
  TicketStatus.REJECTED
];

export const idOf = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value._id) return String(value._id);
  return String(value);
};

export const userIdOf = (user: any): string => {
  return String(user?.id || user?._id || '');
};

export const agentSeesCompany = (user: any, companyId: string): boolean => {
  if (!companyId) return false;
  if (user.canViewAllCompanies) return true;

  const allowed = (user.allowedCompanies || []).map((company: any) => idOf(company));
  if (allowed.length > 0) {
    return allowed.includes(String(companyId));
  }

  return idOf(user.company) === String(companyId);
};

export const canAccessTicket = (user: any, ticket: any): boolean => {
  if (!user || !ticket) return false;

  const role = user.role as UserRole;
  const ticketCompany = idOf(ticket.clientCompany);
  const createdBy = idOf(ticket.createdBy);

  if (role === UserRole.SUPER_ADMIN) return true;
  if (role === UserRole.END_USER) return createdBy === userIdOf(user);
  if (role === UserRole.CLIENT_ADMIN) return ticketCompany === idOf(user.company);
  if (role === UserRole.AGENT) {
    if (UNAPPROVED_STATUSES.includes(ticket.status)) return false;
    return agentSeesCompany(user, ticketCompany);
  }

  return false;
};

export const getAccessibleTicket = async (user: any, ticketId: string, res: Response) => {
  const ticket = await Ticket.findById(ticketId);
  if (!ticket) {
    res.status(404).json({ message: 'Ticket not found' });
    return null;
  }

  if (!canAccessTicket(user, ticket)) {
    res.status(403).json({ message: 'You do not have access to this ticket' });
    return null;
  }

  return ticket;
};

export const findAgentsForCompany = async (companyId: string) => {
  const agents = await User.find({
    role: UserRole.AGENT,
    status: UserStatus.ACTIVE
  });

  return agents.filter((agent) => agentSeesCompany(agent, companyId));
};
