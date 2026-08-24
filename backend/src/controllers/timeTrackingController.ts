import { Request, Response } from 'express';
import mongoose from 'mongoose';
import TimeEntry from '../models/TimeEntry';
import User from '../models/User';
import Ticket from '../models/Ticket';
import Company, { ICompany } from '../models/Company';
import { IUser } from '../models/User';
import { UserRole } from '../types';
import { getAccessibleTicket } from '../utils/ticketAccess';

const toHours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;
const toCost = (seconds: number, hourlyRate: number) =>
  Math.round((seconds / 3600) * hourlyRate * 100) / 100;

const parseUsagePeriod = (query: any) => {
  const rawStart = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const rawEnd = typeof query.endDate === 'string' ? query.endDate.trim() : '';

  if (rawStart && rawEnd) {
    const startDate = new Date(rawStart);
    const endDate = new Date(rawEnd);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new Error('Invalid date range');
    }
    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);
    if (startDate > endDate) {
      throw new Error('Start date must be before end date');
    }
    return {
      startDate,
      endDate,
      month: startDate.getMonth() + 1,
      year: startDate.getFullYear()
    };
  }

  const now = new Date();
  const year = query.year ? parseInt(query.year, 10) : now.getFullYear();
  const month = query.month ? parseInt(query.month, 10) : now.getMonth() + 1;
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    throw new Error('Invalid month or year');
  }

  return {
    startDate: new Date(year, month - 1, 1),
    endDate: new Date(year, month, 0, 23, 59, 59, 999),
    month,
    year
  };
};

const countByStatus = (tickets: Array<{ status?: string }>) => {
  const byStatus: Record<string, number> = {};
  for (const ticket of tickets) {
    const status = ticket.status || 'UNKNOWN';
    byStatus[status] = (byStatus[status] || 0) + 1;
  }
  return byStatus;
};

const companyIdOf = (user: any) => user?.company?._id || user?.company;

/**
 * Preuzima statistiku vremena za sve agente (SUPER_ADMIN view)
 * Grupise po agentu, mesecima i danima
 */
export const getAgentTimeStats = async (req: any, res: Response) => {
  try {
    const { month, year } = req.query;
    
    // Samo SUPER_ADMIN može da vidi ove statistike
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ 
        message: 'Only SUPER_ADMIN can view time stats' 
      });
    }

    const currentDate = new Date();
    const targetYear = year ? parseInt(year) : currentDate.getFullYear();
    const targetMonth = month ? parseInt(month) : currentDate.getMonth() + 1;

    // Početak i kraj meseca
    const startDate = new Date(targetYear, targetMonth - 1, 1);
    const endDate = new Date(targetYear, targetMonth, 0, 23, 59, 59);

    // Preuzmi sve time entries za taj mesec
    const timeEntries = await TimeEntry.find({
      startTime: {
        $gte: startDate,
        $lte: endDate
      }
    })
      .populate('agent', 'firstName lastName email role')
      .populate('ticket', 'ticketNumber title')
      .sort({ startTime: 1 });

    // Grupiši po agentima
    const agentStats: any = {};

    for (const entry of timeEntries) {
      if (!entry.agent) continue;

      const agentId = (entry.agent as any)._id.toString();
      
      if (!agentStats[agentId]) {
        agentStats[agentId] = {
          agent: {
            _id: (entry.agent as any)._id,
            firstName: (entry.agent as any).firstName,
            lastName: (entry.agent as any).lastName,
            email: (entry.agent as any).email,
            role: (entry.agent as any).role
          },
          totalMinutes: 0,
          totalHours: 0,
          ticketCount: 0,
          dailyBreakdown: {},
          entries: []
        };
      }

      // Koristi billable vreme (durationSeconds je već zaokruženo na 30 min)
      const billableMinutes = Math.floor(entry.durationSeconds / 60);
      agentStats[agentId].totalMinutes += billableMinutes;
      agentStats[agentId].ticketCount++;

      // Grupiši po danima
      const day = new Date(entry.startTime).getDate();
      if (!agentStats[agentId].dailyBreakdown[day]) {
        agentStats[agentId].dailyBreakdown[day] = {
          day: day,
          minutes: 0,
          hours: 0,
          tickets: []
        };
      }

      agentStats[agentId].dailyBreakdown[day].minutes += billableMinutes;
      agentStats[agentId].dailyBreakdown[day].tickets.push({
        ticketNumber: (entry.ticket as any).ticketNumber,
        ticketTitle: (entry.ticket as any).title,
        minutes: billableMinutes,
        startTime: entry.startTime,
        endTime: entry.endTime
      });

      // Dodaj u listu svih entries
      agentStats[agentId].entries.push({
        ticket: {
          _id: (entry.ticket as any)._id,
          ticketNumber: (entry.ticket as any).ticketNumber,
          title: (entry.ticket as any).title
        },
        minutes: billableMinutes,
        startTime: entry.startTime,
        endTime: entry.endTime,
        billable: entry.billable
      });
    }

    // Izračunaj sate i sortiraj dnevne podatke
    const agentList = Object.values(agentStats).map((stats: any) => {
      stats.totalHours = parseFloat((stats.totalMinutes / 60).toFixed(2));
      
      // Konvertuj dailyBreakdown u array i izračunaj sate
      stats.dailyBreakdown = Object.values(stats.dailyBreakdown)
        .map((day: any) => {
          day.hours = parseFloat((day.minutes / 60).toFixed(2));
          return day;
        })
        .sort((a: any, b: any) => a.day - b.day);

      return stats;
    });

    // Sortiraj po ukupnom vremenu (najviše prvo)
    agentList.sort((a: any, b: any) => b.totalMinutes - a.totalMinutes);

    // Grupiši po kompanijama na osnovu tiketa (korisnika koji su ih otvorili)
    const companyStats: any = {};
    
    // Dohvati sve tikete za taj mesec
    const tickets = await Ticket.find({
      createdAt: {
        $gte: startDate,
        $lte: endDate
      }
    }).populate('clientCompany createdBy');
    
    // Za svaki tiket, sabiraj vreme koje je utrošeno na njemu
    for (const ticket of tickets) {
      const company = ticket.clientCompany as unknown as ICompany;
      const companyName = company?.name || 'Unknown company';
      
      // Dohvati sve time entries za ovaj tiket
      const ticketTimeEntries = await TimeEntry.find({
        ticket: ticket._id,
        startTime: {
          $gte: startDate,
          $lte: endDate
        }
      }).populate('agent', 'firstName lastName role');
      
      if (ticketTimeEntries.length === 0) continue;
      
      // Saberi ukupno vreme za ovaj tiket
      const ticketTotalMinutes = ticketTimeEntries.reduce((sum, entry) => {
        return sum + Math.floor(entry.durationSeconds / 60);
      }, 0);
      
      if (ticketTotalMinutes === 0) continue;
      
      if (!companyStats[companyName]) {
        companyStats[companyName] = {
          companyName,
          totalMinutes: 0,
          totalHours: 0,
          ticketCount: 0,
          tickets: [],
          agents: new Set() // Koristimo Set da izbegnemo duplikate
        };
      }
      
      // Dodaj vreme za ovaj tiket
      companyStats[companyName].totalMinutes += ticketTotalMinutes;
      companyStats[companyName].ticketCount++;
      
      // Dodaj informacije o tiketu
      const creator = ticket.createdBy as unknown as IUser;
      companyStats[companyName].tickets.push({
        ticketNumber: ticket.ticketNumber,
        title: ticket.title,
        minutes: ticketTotalMinutes,
        hours: parseFloat((ticketTotalMinutes / 60).toFixed(2)),
        createdBy: creator ? `${creator.firstName} ${creator.lastName}` : 'Nepoznato'
      });
      
      // Dodaj agente koji su radili na ovom tiketu
      ticketTimeEntries.forEach(entry => {
        if (entry.agent) {
          companyStats[companyName].agents.add(entry.agent._id.toString());
        }
      });
    }

    const companyList = Object.values(companyStats).map((company: any) => {
      company.totalHours = parseFloat((company.totalMinutes / 60).toFixed(2));
      company.agentCount = company.agents.size;
      company.agents = Array.from(company.agents); // Konvertuj Set u array
      return company;
    });

    // Sortiraj kompanije po ukupnom vremenu (najviše prvo)
    companyList.sort((a: any, b: any) => b.totalMinutes - a.totalMinutes);

    res.status(200).json({
      success: true,
      month: targetMonth,
      year: targetYear,
      monthName: new Date(targetYear, targetMonth - 1).toLocaleString('sr-RS', { month: 'long' }),
      totalAgents: agentList.length,
      agents: agentList,
      companyAnalysis: companyList
    });
  } catch (error: any) {
    console.error('Error fetching time stats:', error);
    res.status(500).json({ 
      message: 'Error fetching time stats', 
      error: error.message 
    });
  }
};

/**
 * Preuzima ukupno vreme za jedan tiket - actual i billable (svi korisnici)
 * END_USER i CLIENT_ADMIN vide samo billable
 * SUPER_ADMIN vidi oba
 */
export const getTicketTotalTime = async (req: any, res: Response) => {
  try {
    const { ticketId } = req.params;
    const ticket = await getAccessibleTicket(req.user, ticketId, res);
    if (!ticket) return;

    const timeEntries = await TimeEntry.find({ ticket: ticketId });

    // Sumiraj ACTUAL vreme (realno vreme) - koristi actualSeconds polje
    const totalActualSeconds = timeEntries.reduce((sum, entry) => {
      return sum + (entry.actualSeconds || 0);
    }, 0);

    // Sumiraj BILLABLE vreme (durationSeconds je zaokruženo na 30 min)
    const totalBillableSeconds = timeEntries.reduce((sum, entry) => {
      return sum + entry.durationSeconds;
    }, 0);

    const actualMinutes = Math.floor(totalActualSeconds / 60);
    const actualHours = Math.floor(actualMinutes / 60);
    const actualMinutesRemainder = actualMinutes % 60;
    
    const billableMinutes = Math.floor(totalBillableSeconds / 60);
    const billableHours = Math.floor(billableMinutes / 60);
    const billableMinutesRemainder = billableMinutes % 60;

    res.status(200).json({
      success: true,
      ticketId,
      // Actual time (realno vreme svih agenata)
      actualMinutes,
      actualHours,
      actualMinutesRemainder,
      // Billable time (zaokruženo vreme svih agenata)
      billableMinutes,
      billableHours,
      billableMinutesRemainder,
      // Legacy polja za kompatibilnost (billable)
      totalMinutes: billableMinutes,
      totalHours: billableHours,
      entryCount: timeEntries.length
    });
  } catch (error: any) {
    console.error('Error fetching ticket time:', error);
    res.status(500).json({ 
      message: 'Error fetching ticket time', 
      error: error.message 
    });
  }
};

/**
 * Preuzima detaljnu statistiku za jednog agenta
 */
export const getAgentDetailedStats = async (req: any, res: Response) => {
  try {
    const { agentId } = req.params;
    const { startDate, endDate } = req.query;

    // Only SUPER_ADMIN can view detailed stats
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ 
        message: 'Only SUPER_ADMIN can view detailed stats' 
      });
    }

    const agent = await User.findById(agentId);
    if (!agent) {
      return res.status(404).json({ message: 'Agent not found' });
    }

    const filter: any = { agent: agentId };

    if (startDate && endDate) {
      filter.startTime = {
        $gte: new Date(startDate as string),
        $lte: new Date(endDate as string)
      };
    }

    const timeEntries = await TimeEntry.find(filter)
      .populate('ticket', 'ticketNumber title status')
      .sort({ startTime: -1 });

    const totalMinutes = timeEntries.reduce((sum, entry) => {
      return sum + Math.floor(entry.durationSeconds / 60);
    }, 0);

    const totalHours = parseFloat((totalMinutes / 60).toFixed(2));

    res.status(200).json({
      success: true,
      agent: {
        _id: agent._id,
        firstName: agent.firstName,
        lastName: agent.lastName,
        email: agent.email,
        role: agent.role
      },
      totalMinutes,
      totalHours,
      entryCount: timeEntries.length,
      entries: timeEntries.map(entry => ({
        _id: entry._id,
        ticket: entry.ticket,
        startTime: entry.startTime,
        endTime: entry.endTime,
        minutes: Math.floor(entry.durationSeconds / 60),
        hours: parseFloat((entry.durationSeconds / 3600).toFixed(2)),
        billable: entry.billable,
        note: entry.note
      }))
    });
  } catch (error: any) {
    console.error('Error fetching detailed stats:', error);
    res.status(500).json({ 
      message: 'Error fetching detailed stats', 
      error: error.message 
    });
  }
};

/**
 * Preuzima agentovo vreme na određenom tiketu
 * AGENT vidi samo svoje vreme, SUPER_ADMIN vidi bilo koga
 */
export const getAgentTimeOnTicket = async (req: any, res: Response) => {
  try {
    const { ticketId, agentId } = req.params;
    const requestingUser = req.user;
    const ticket = await getAccessibleTicket(requestingUser, ticketId, res);
    if (!ticket) return;

    // AGENT može da vidi samo svoje vreme
    if (requestingUser.role === 'AGENT' && requestingUser.id !== agentId) {
      return res.status(403).json({ message: 'You can only view your own time' });
    }

    // Dohvati sve time entries za ovog agenta na ovom tiketu
    const timeEntries = await TimeEntry.find({
      ticket: ticketId,
      agent: agentId
    }).sort({ startTime: 1 });

    if (timeEntries.length === 0) {
      return res.json({
        success: true,
        hasWorked: false,
        actualSeconds: 0,
        actualMinutes: 0,
        actualHours: 0,
        billableSeconds: 0,
        billableMinutes: 0,
        billableHours: 0,
        entries: []
      });
    }

    // Izračunaj actual time (realno vreme) - koristi actualSeconds polje
    const actualSeconds = timeEntries.reduce((sum, entry) => {
      return sum + (entry.actualSeconds || 0);
    }, 0);

    // Izračunaj billable time (zaokruženo vreme) - durationSeconds je zaokruženo na 30 min
    const billableSeconds = timeEntries.reduce((sum, entry) => sum + entry.durationSeconds, 0);

    const actualMinutes = Math.floor(actualSeconds / 60);
    const actualHours = Math.floor(actualMinutes / 60);
    const actualMinutesRemainder = actualMinutes % 60;
    
    const billableMinutes = Math.floor(billableSeconds / 60);
    const billableHours = Math.floor(billableMinutes / 60);
    const billableMinutesRemainder = billableMinutes % 60;

    res.json({
      success: true,
      hasWorked: true,
      actualSeconds,
      actualMinutes,
      actualHours,
      actualMinutesRemainder,
      billableSeconds,
      billableMinutes,
      billableHours,
      billableMinutesRemainder,
      entries: timeEntries.map(entry => ({
        _id: entry._id,
        startTime: entry.startTime,
        endTime: entry.endTime,
        durationSeconds: entry.durationSeconds,
        note: entry.note,
        createdAt: entry.createdAt
      }))
    });
  } catch (error: any) {
    console.error('Error fetching agent time on ticket:', error);
    res.status(500).json({ 
      message: 'Error fetching agent time', 
      error: error.message 
    });
  }
};

/**
 * Preuzima agentovo actual time na tiketu (samo za AGENT ulogu)
 * Agent vidi samo svoje actual vreme na tom tiketu
 */
export const getMyTimeOnTicket = async (req: any, res: Response) => {
  try {
    const { ticketId } = req.params;
    const agentId = req.user.id;

    // Only AGENT can use this route
    if (req.user.role !== 'AGENT') {
      return res.status(403).json({ message: 'Only AGENT can use this route' });
    }

    const ticket = await getAccessibleTicket(req.user, ticketId, res);
    if (!ticket) return;

    // Dohvati sve time entries za ovog agenta na ovom tiketu
    const timeEntries = await TimeEntry.find({
      ticket: ticketId,
      agent: agentId
    }).sort({ startTime: 1 });

    if (timeEntries.length === 0) {
      return res.json({
        success: true,
        hasWorked: false,
        actualMinutes: 0,
        actualHours: 0,
        actualMinutesRemainder: 0,
        entries: []
      });
    }

    // Izračunaj actual time (realno vreme) - koristi actualSeconds polje
    const actualSeconds = timeEntries.reduce((sum, entry) => {
      return sum + (entry.actualSeconds || 0);
    }, 0);

    const actualMinutes = Math.floor(actualSeconds / 60);
    const actualHours = Math.floor(actualMinutes / 60);
    const actualMinutesRemainder = actualMinutes % 60;

    res.json({
      success: true,
      hasWorked: true,
      actualSeconds,
      actualMinutes,
      actualHours,
      actualMinutesRemainder,
      entries: timeEntries.map(entry => ({
        _id: entry._id,
        startTime: entry.startTime,
        endTime: entry.endTime,
        actualSeconds: entry.actualSeconds,
        durationSeconds: entry.durationSeconds,
        note: entry.note,
        createdAt: entry.createdAt
      }))
    });
  } catch (error: any) {
    console.error('Error fetching agent time:', error);
    res.status(500).json({ 
      message: 'Error fetching agent time', 
      error: error.message 
    });
  }
};

/**
 * Personal ticket + hours stats for the selected month (or custom range).
 * Any authenticated user can see their own numbers.
 */
export const getMyUsageStats = async (req: any, res: Response) => {
  try {
    const period = parseUsagePeriod(req.query);
    const userId = req.user._id;
    const isAgentLike = [UserRole.AGENT, UserRole.SUPER_ADMIN].includes(req.user.role);
    const range = { $gte: period.startDate, $lte: period.endDate };

    const [openedTickets, loggedEntries, hoursOnTicketsAgg, company] = await Promise.all([
      Ticket.find({ createdBy: userId, createdAt: range }).select('status'),
      isAgentLike
        ? TimeEntry.find({ agent: userId, startTime: range }).select('actualSeconds')
        : Promise.resolve([] as any[]),
      TimeEntry.aggregate([
        { $match: { startTime: range, billable: { $ne: false } } },
        { $lookup: { from: 'tickets', localField: 'ticket', foreignField: '_id', as: 't' } },
        { $unwind: '$t' },
        { $match: { 't.createdBy': userId } },
        { $group: { _id: null, billableSeconds: { $sum: '$durationSeconds' } } }
      ]),
      companyIdOf(req.user) ? Company.findById(companyIdOf(req.user)).select('billing') : Promise.resolve(null)
    ]);

    const loggedActualSeconds = loggedEntries.reduce((sum, entry) => sum + (entry.actualSeconds || 0), 0);
    const hoursOnMyTicketsSeconds = hoursOnTicketsAgg[0]?.billableSeconds || 0;
    const hourlyRate = company?.billing?.hourlyRate || 0;
    const currency = company?.billing?.currency || 'EUR';

    res.json({
      success: true,
      period: {
        startDate: period.startDate,
        endDate: period.endDate,
        month: period.month,
        year: period.year
      },
      ticketsOpened: openedTickets.length,
      byStatus: countByStatus(openedTickets),
      hoursLogged: isAgentLike ? toHours(loggedActualSeconds) : null,
      hoursOnMyTickets: toHours(hoursOnMyTicketsSeconds),
      hourlyRate,
      currency,
      cost: hourlyRate > 0 ? toCost(hoursOnMyTicketsSeconds, hourlyRate) : null
    });
  } catch (error: any) {
    const status = error.message?.startsWith('Invalid') || error.message?.startsWith('Start') ? 400 : 500;
    console.error('Error fetching personal usage stats:', error);
    res.status(status).json({
      message: status === 400 ? error.message : 'Error fetching usage stats',
      error: error.message
    });
  }
};

/**
 * Per-employee tickets opened + billable cost for a client company.
 * CLIENT_ADMIN sees their company. SUPER_ADMIN can pass companyId.
 */
export const getCompanyEmployeeUsage = async (req: any, res: Response) => {
  try {
    const period = parseUsagePeriod(req.query);
    const range = { $gte: period.startDate, $lte: period.endDate };

    let companyId: any;
    if (req.user.role === UserRole.CLIENT_ADMIN) {
      companyId = companyIdOf(req.user);
    } else if (req.user.role === UserRole.SUPER_ADMIN) {
      companyId = req.query.companyId;
    } else {
      return res.status(403).json({ message: 'Not allowed to view company usage' });
    }

    if (!companyId || !mongoose.Types.ObjectId.isValid(String(companyId))) {
      return res.status(400).json({ message: 'Company is required' });
    }

    const companyOid = new mongoose.Types.ObjectId(String(companyId));
    const company = await Company.findById(companyOid).select('name billing');
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const [users, openedTickets, timeAgg] = await Promise.all([
      User.find({ company: companyOid }).select('firstName lastName email role status'),
      Ticket.find({
        clientCompany: companyOid,
        createdAt: range
      }).select('createdBy status'),
      TimeEntry.aggregate([
        { $match: { startTime: range, billable: { $ne: false } } },
        { $lookup: { from: 'tickets', localField: 'ticket', foreignField: '_id', as: 't' } },
        { $unwind: '$t' },
        { $match: { 't.clientCompany': companyOid } },
        { $group: { _id: '$t.createdBy', billableSeconds: { $sum: '$durationSeconds' } } }
      ])
    ]);

    const openedByUser: Record<string, { count: number; byStatus: Record<string, number> }> = {};
    for (const ticket of openedTickets) {
      const uid = String(ticket.createdBy);
      if (!openedByUser[uid]) {
        openedByUser[uid] = { count: 0, byStatus: {} };
      }
      openedByUser[uid].count += 1;
      const status = ticket.status || 'UNKNOWN';
      openedByUser[uid].byStatus[status] = (openedByUser[uid].byStatus[status] || 0) + 1;
    }

    const secondsByUser: Record<string, number> = {};
    for (const row of timeAgg) {
      secondsByUser[String(row._id)] = row.billableSeconds || 0;
    }

    const hourlyRate = company.billing?.hourlyRate || 0;
    const currency = company.billing?.currency || 'EUR';

    const employees = users.map((user) => {
      const uid = String(user._id);
      const billableSeconds = secondsByUser[uid] || 0;
      const opened = openedByUser[uid] || { count: 0, byStatus: {} };
      return {
        user: {
          _id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          role: user.role,
          status: user.status
        },
        ticketsOpened: opened.count,
        byStatus: opened.byStatus,
        billableHours: toHours(billableSeconds),
        cost: hourlyRate > 0 ? toCost(billableSeconds, hourlyRate) : null
      };
    }).sort((a, b) => {
      const costDiff = (b.cost || 0) - (a.cost || 0);
      if (costDiff !== 0) return costDiff;
      const hoursDiff = b.billableHours - a.billableHours;
      if (hoursDiff !== 0) return hoursDiff;
      return b.ticketsOpened - a.ticketsOpened;
    });

    const totalTickets = employees.reduce((sum, row) => sum + row.ticketsOpened, 0);
    const totalHours = employees.reduce((sum, row) => sum + row.billableHours, 0);
    const totalCost = hourlyRate > 0
      ? employees.reduce((sum, row) => sum + (row.cost || 0), 0)
      : null;

    res.json({
      success: true,
      company: {
        _id: company._id,
        name: company.name,
        hourlyRate,
        currency
      },
      period: {
        startDate: period.startDate,
        endDate: period.endDate,
        month: period.month,
        year: period.year
      },
      employees,
      totals: {
        ticketsOpened: totalTickets,
        billableHours: Math.round(totalHours * 100) / 100,
        cost: totalCost === null ? null : Math.round(totalCost * 100) / 100
      }
    });
  } catch (error: any) {
    const status = error.message?.startsWith('Invalid') || error.message?.startsWith('Start') ? 400 : 500;
    console.error('Error fetching company employee usage:', error);
    res.status(status).json({
      message: status === 400 ? error.message : 'Error fetching company usage',
      error: error.message
    });
  }
};