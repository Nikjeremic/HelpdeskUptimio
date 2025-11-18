import { Request, Response } from 'express';
import TimeEntry from '../models/TimeEntry';
import User from '../models/User';
import Ticket from '../models/Ticket';
import { ICompany } from '../models/Company';
import { IUser } from '../models/User';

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
        message: 'Samo SUPER_ADMIN može da vidi statistike vremena' 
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
      const companyName = company?.name || 'Nepoznata kompanija';
      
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
    console.error('Greška pri preuzimanju statistike vremena:', error);
    res.status(500).json({ 
      message: 'Greška pri preuzimanju statistike vremena', 
      error: error.message 
    });
  }
};

/**
 * Preuzima ukupno vreme za jedan tiket - actual i billable (svi korisnici)
 * END_USER i CLIENT_ADMIN vide samo billable
 * SUPER_ADMIN vidi oba
 */
export const getTicketTotalTime = async (req: Request, res: Response) => {
  try {
    const { ticketId } = req.params;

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
    console.error('Greška pri preuzimanju vremena za tiket:', error);
    res.status(500).json({ 
      message: 'Greška pri preuzimanju vremena za tiket', 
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

    // Samo SUPER_ADMIN može da vidi detaljne statistike
    if (req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ 
        message: 'Samo SUPER_ADMIN može da vidi detaljne statistike' 
      });
    }

    const agent = await User.findById(agentId);
    if (!agent) {
      return res.status(404).json({ message: 'Agent nije pronađen' });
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
    console.error('Greška pri preuzimanju detaljnih statistika:', error);
    res.status(500).json({ 
      message: 'Greška pri preuzimanju detaljnih statistika', 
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

    // AGENT može da vidi samo svoje vreme
    if (requestingUser.role === 'AGENT' && requestingUser.id !== agentId) {
      return res.status(403).json({ message: 'Možete videti samo svoje vreme' });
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
    console.error('Greška pri preuzimanju agentovog vremena na tiketu:', error);
    res.status(500).json({ 
      message: 'Greška pri preuzimanju agentovog vremena', 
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

    // Samo AGENT može da koristi ovu rutu
    if (req.user.role !== 'AGENT') {
      return res.status(403).json({ message: 'Samo AGENT može da koristi ovu rutu' });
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
    console.error('Greška pri preuzimanju agentovog vremena:', error);
    res.status(500).json({ 
      message: 'Greška pri preuzimanju agentovog vremena', 
      error: error.message 
    });
  }
};