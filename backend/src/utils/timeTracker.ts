import TimeEntry from '../models/TimeEntry';
import Ticket from '../models/Ticket';
import TicketActivity from '../models/TicketActivity';

/**
 * Zaokružuje minute na najbližih 30 minuta
 * @param minutes - Ukupno minuta
 * @returns Zaokruženo na 30min
 */
export const roundToNearest30Minutes = (minutes: number): number => {
  return Math.ceil(minutes / 30) * 30;
};

/**
 * Konvertuje sekunde u zaokružene minute
 * @param seconds - Ukupno sekundi
 * @returns Zaokruženo na 30min (u minutama)
 */
export const roundSecondsTo30Minutes = (seconds: number): number => {
  const minutes = Math.floor(seconds / 60);
  return roundToNearest30Minutes(minutes);
};

/**
 * Automatski kreira time entry kada se tiket zatvara
 * Kreira zasebne time entries za svakog agenta koji je radio na tiketu
 * @param ticketId - ID tiketa
 * @param closedBy - ID korisnika koji zatvara
 */
export const createAutoTimeEntry = async (ticketId: any, closedBy: any): Promise<void> => {
  try {
    const ticket = await Ticket.findById(ticketId);
    
    if (!ticket) {
      console.error('Tiket nije pronađen za time tracking');
      return;
    }

    // VAŽNO: Ne kreira se time entry ako tiket nije bio dodeljen nekom agentu
    // (npr. END_USER zatvori tiket koji niko nije preuzeo)
    if (!ticket.assignedTo) {
      console.log(`⚠️ Tiket ${ticket.ticketNumber} nije dodeljen nikom - TIME ENTRY SE NE KREIRA`);
      return;
    }

    // Preuzmi sve aktivnosti za ovaj tiket da vidimo ko je radio i koliko
    const activities = await TicketActivity.find({ ticket: ticketId })
      .populate('performedBy', 'firstName lastName')
      .sort({ createdAt: 1 });

    // Pronađi sve ASSIGNED i UNASSIGNED događaje da vidimo ko je kada radio
    const assignments: Array<{ agent: any; startTime: Date; endTime?: Date }> = [];
    let currentAgent: any = null;
    let currentStartTime: Date | null = null;

    for (const activity of activities) {
      if (activity.activityType === 'ASSIGNED') {
        // Neko je preuzeo tiket
        currentAgent = activity.details?.assignedTo || activity.performedBy._id;
        currentStartTime = activity.createdAt;
      } else if (activity.activityType === 'ESCALATED') {
        // Eskalacija - završi vreme za trenutnog agenta
        if (currentAgent && currentStartTime) {
          assignments.push({
            agent: currentAgent,
            startTime: currentStartTime,
            endTime: activity.createdAt
          });
          currentAgent = null;
          currentStartTime = null;
        }
      }
    }

    // Ako postoji trenutni agent (nije eskalirao), dodaj do sada
    if (currentAgent && currentStartTime) {
      assignments.push({
        agent: currentAgent,
        startTime: currentStartTime,
        endTime: new Date()
      });
    }

    // Ako nema assignments (tiket preuzet pre implementacije tracking-a), koristi staru logiku
    if (assignments.length === 0) {
      const startTime = ticket.createdAt;
      const endTime = new Date();
      const durationSeconds = Math.floor((endTime.getTime() - startTime.getTime()) / 1000);
      const roundedMinutes = roundSecondsTo30Minutes(durationSeconds);
      const roundedSeconds = roundedMinutes * 60;

      await TimeEntry.create({
        ticket: ticketId,
        agent: ticket.assignedTo,
        startTime: startTime,
        endTime: endTime,
        durationSeconds: roundedSeconds,
        billable: true,
        note: `Automatski obračunato vreme (zaokruženo na ${roundedMinutes} min)`
      });

      console.log(`✅ Time entry kreiran za tiket ${ticket.ticketNumber}: ${roundedMinutes} minuta`);
      return;
    }

    // Kreiraj time entry za svakog agenta koji je radio
    for (const assignment of assignments) {
      const durationSeconds = Math.floor(
        ((assignment.endTime?.getTime() || Date.now()) - assignment.startTime.getTime()) / 1000
      );
      const roundedMinutes = roundSecondsTo30Minutes(durationSeconds);
      const roundedSeconds = roundedMinutes * 60;

      await TimeEntry.create({
        ticket: ticketId,
        agent: assignment.agent,
        startTime: assignment.startTime,
        endTime: assignment.endTime || new Date(),
        durationSeconds: roundedSeconds,
        billable: true,
        note: `Automatski obračunato vreme (zaokruženo na ${roundedMinutes} min)`
      });

      console.log(`✅ Time entry kreiran za tiket ${ticket.ticketNumber}: ${roundedMinutes} minuta (agent: ${assignment.agent})`);
    }
  } catch (error) {
    console.error('Greška pri kreiranju time entry:', error);
    // Ne bacaj grešku - time tracking ne sme da pokvari glavni flow
  }
};

/**
 * Vraća ukupno vreme utrošeno na tiket
 * @param ticketId - ID tiketa
 * @returns Ukupno vreme u minutama
 */
export const getTotalTimeForTicket = async (ticketId: string): Promise<number> => {
  try {
    const timeEntries = await TimeEntry.find({ ticket: ticketId });
    const totalSeconds = timeEntries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
    return Math.floor(totalSeconds / 60);
  } catch (error) {
    console.error('Greška pri preuzimanju vremena:', error);
    return 0;
  }
};

