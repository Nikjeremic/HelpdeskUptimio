import { Request, Response } from 'express';
import Ticket from '../models/Ticket';
import ChatMessage from '../models/ChatMessage';
import { TicketStatus } from '../types';
import { notifyTicketCreated, notifyTicketApproved, notifyTicketRejected, notifyTicketAssigned, notifyTicketResolved } from '../utils/notificationService';
import { logActivity, getTicketActivities } from '../utils/activityLogger';
import { ActivityType } from '../models/TicketActivity';
import { createAutoTimeEntry } from '../utils/timeTracker';
import { sendTicketAssignedEmail, sendTicketStatusChangedEmail, sendNewMessageEmail } from '../utils/emailService';
import User from '../models/User';

export const createTicket = async (req: any, res: Response) => {
  try {
    // Generisanje ticket broja
    const count = await Ticket.countDocuments();
    const ticketNumber = `TKT-${String(count + 1).padStart(6, '0')}`;
    
    const ticketData = {
      ...req.body,
      ticketNumber,
      createdBy: req.user.id,
      clientCompany: req.user.company,
      // Svi novi tiketi kreću kao PENDING_APPROVAL osim ako ih kreira CLIENT_ADMIN ili viši
      status: ['CLIENT_ADMIN', 'SUPER_ADMIN'].includes(req.user.role) 
        ? (req.body.status || TicketStatus.NEW)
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
        note: 'Tiket kreiran'
      }
    });

    res.status(201).json({ success: true, ticket: populatedTicket });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri kreiranju tiketa', error: error.message });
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
      // AGENT visibility can be limited to specific companies unless canViewAllCompanies
      if (req.user.canViewAllCompanies) {
        // no filter -> all companies
      } else if (Array.isArray(req.user.allowedCompanies) && req.user.allowedCompanies.length > 0) {
        filter.clientCompany = { $in: req.user.allowedCompanies };
      } else if (req.user.company) {
        // fallback to their own company if set
        filter.clientCompany = req.user.company;
      }
      // Može da rešava probleme bez čekanja odobrenja
      // Nema filtriranja
    } else if (req.user.role === 'SUPER_ADMIN') {
      // SUPER_ADMIN vidi sve tikete svih kompanija
      // Nema filtriranja
    }

    if (status) filter.status = status;
    if (category) filter.category = category;
    if (assignedTo) filter.assignedTo = assignedTo;

    const tickets = await Ticket.find(filter)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type')
      .populate('assignedTo', 'firstName lastName email')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: tickets.length, tickets });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju tiketa', error: error.message });
  }
};

export const getTicket = async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email avatar')
      .populate('clientCompany', 'name type email')
      .populate('assignedTo', 'firstName lastName email avatar')
      .populate('statusHistory.changedBy', 'firstName lastName email');

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    res.status(200).json({ success: true, ticket });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju tiketa', error: error.message });
  }
};

export const updateTicket = async (req: any, res: Response) => {
  try {
    // Prvo učitaj stari tiket da vidimo šta se promenilo
    const oldTicket = await Ticket.findById(req.params.id);
    if (!oldTicket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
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
      return res.status(404).json({ message: 'Tiket nije pronađen' });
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
          note: `Status promenjen: ${oldStatus} → ${req.body.status}`
        }
      });

      // Ako je status promenjen na CLOSED ili RESOLVED, kreiraj time entry
      if (req.body.status === TicketStatus.CLOSED || req.body.status === TicketStatus.RESOLVED) {
        await createAutoTimeEntry(ticket._id, req.user.id);
      }

      // Pošalji email korisniku o promeni statusa
      try {
        const ticketCreator = await User.findById(ticket.createdBy._id);
        if (ticketCreator) {
          await sendTicketStatusChangedEmail(
            ticket,
            ticketCreator,
            oldStatus,
            req.body.status
          );
          console.log(`📧 Email o promeni statusa poslat: ${ticketCreator.email}`);
        }
      } catch (emailError) {
        console.error('❌ Greška pri slanju email-a:', emailError);
      }
    }

    res.status(200).json({ success: true, ticket });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri ažuriranju tiketa', error: error.message });
  }
};

export const deleteTicket = async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findByIdAndDelete(req.params.id);

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    res.status(200).json({ success: true, message: 'Tiket je obrisan' });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri brisanju tiketa', error: error.message });
  }
};

export const getTicketMessages = async (req: Request, res: Response) => {
  try {
    const messages = await ChatMessage.find({ ticket: req.params.id })
      .populate('sender', 'firstName lastName email avatar')
      .sort({ createdAt: 1 });

    res.status(200).json({ success: true, count: messages.length, messages });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju poruka', error: error.message });
  }
};

export const getTicketActivity = async (req: Request, res: Response) => {
  try {
    const activities = await getTicketActivities(req.params.id);
    res.status(200).json({ success: true, activities });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju aktivnosti tiketa', error: error.message });
  }
};

export const sendMessage = async (req: any, res: Response) => {
  try {
    const { message } = req.body;
    
    if (!message || !message.trim()) {
      return res.status(400).json({ message: 'Poruka ne može biti prazna' });
    }

    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    const chatMessage = await ChatMessage.create({
      ticket: req.params.id,
      sender: req.user.id,
      message: message.trim()
    });

    const populatedMessage = await ChatMessage.findById(chatMessage._id)
      .populate('sender', 'firstName lastName email avatar');

    // Loguj aktivnost - MESSAGE_SENT
    await logActivity({
      ticketId: req.params.id,
      activityType: ActivityType.MESSAGE_SENT,
      performedBy: req.user.id,
      details: {
        message: message.trim().substring(0, 100) // Prvih 100 karaktera poruke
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
            message.trim()
          );
          console.log(`📧 Email o novoj poruci poslat: ${(ticketWithDetails.createdBy as any).email}`);
        }
        
        // Pošalji agentu koji je assigned na tiket (ako nije on poslao poruku)
        if (ticketWithDetails.assignedTo && ticketWithDetails.assignedTo._id.toString() !== req.user.id) {
          await sendNewMessageEmail(
            ticketWithDetails,
            ticketWithDetails.assignedTo as any,
            sender,
            message.trim()
          );
          console.log(`📧 Email o novoj poruci poslat: ${(ticketWithDetails.assignedTo as any).email}`);
        }
      }
    } catch (emailError) {
      console.error('❌ Greška pri slanju email-a:', emailError);
    }

    res.status(201).json({ success: true, message: populatedMessage });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri slanju poruke', error: error.message });
  }
};

// Approve ticket - samo CLIENT_ADMIN može
export const approveTicket = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id).populate('clientCompany');

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // CLIENT_ADMIN može odobravati samo tikete SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (ticket.clientCompany._id.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Možete odobravati samo tikete svoje kompanije' 
        });
      }
    }

    // Proveri da li je tiket u PENDING_APPROVAL statusu
    if (ticket.status !== TicketStatus.PENDING_APPROVAL) {
      return res.status(400).json({ 
        message: 'Samo tiketi sa statusom PENDING_APPROVAL mogu biti odobreni' 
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
        note: 'Tiket odobren'
      }
    });

    // Pošalji notifikacije
    await notifyTicketApproved(populatedTicket, req.user);

    res.status(200).json({ 
      success: true, 
      message: 'Tiket je odobren i dostupan je agentima',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri odobravanju tiketa', error: error.message });
  }
};

// Reject ticket - samo CLIENT_ADMIN može
export const rejectTicket = async (req: any, res: Response) => {
  try {
    const { reason } = req.body;
    const ticket = await Ticket.findById(req.params.id).populate('clientCompany');

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // CLIENT_ADMIN može odbijati samo tikete SVOJE kompanije
    if (req.user.role === 'CLIENT_ADMIN') {
      if (ticket.clientCompany._id.toString() !== req.user.company.toString()) {
        return res.status(403).json({ 
          message: 'Možete odbijati samo tikete svoje kompanije' 
        });
      }
    }

    // Proveri da li je tiket u PENDING_APPROVAL statusu
    if (ticket.status !== TicketStatus.PENDING_APPROVAL) {
      return res.status(400).json({ 
        message: 'Samo tiketi sa statusom PENDING_APPROVAL mogu biti odbijeni' 
      });
    }

    // Odbij tiket
    ticket.status = TicketStatus.REJECTED;
    ticket.rejectedBy = req.user.id;
    ticket.rejectedAt = new Date();
    ticket.rejectionReason = reason || 'Tiket je odbijen';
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
        note: `Tiket odbijen. Razlog: ${reason || 'Nije naveden razlog'}`
      }
    });

    // Pošalji notifikacije
    await notifyTicketRejected(populatedTicket, req.user, ticket.rejectionReason || 'Tiket je odbijen');

    res.status(200).json({ 
      success: true, 
      message: 'Tiket je odbijen',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri odbijanju tiketa', error: error.message });
  }
};

// End User može da zatvori svoj tiket
export const closeTicketAsEndUser = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type');

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // Proveri da li je korisnik kreator tiketa
    if (ticket.createdBy._id.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Možete zatvoriti samo svoje tikete' });
    }

    // End User može da zatvori tiket samo ako nije već zatvoren
    if (ticket.status === TicketStatus.CLOSED) {
      return res.status(400).json({ message: 'Tiket je već zatvoren' });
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
        note: 'Tiket zatvoren od strane korisnika'
      }
    });

    // Kreiraj time entry automatski
    await createAutoTimeEntry(ticket._id, req.user.id);

    res.status(200).json({ 
      success: true, 
      message: 'Tiket je zatvoren',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri zatvaranju tiketa', error: error.message });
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
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // Proveri da li je korisnik kreator tiketa
    if (ticket.createdBy._id.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Možete zatražiti ponovno otvaranje samo svojih tiketa' });
    }

    // End User može da zatraži ponovno otvaranje samo ako je tiket RESOLVED, REJECTED ili CLOSED
    if (ticket.status !== TicketStatus.RESOLVED && 
        ticket.status !== TicketStatus.REJECTED && 
        ticket.status !== TicketStatus.CLOSED) {
      return res.status(400).json({ 
        message: 'Možete zatražiti ponovno otvaranje samo rešenih, zatvorenih ili odbijenih tiketa' 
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
        note: 'Korisnik zatražio ponovno otvaranje tiketa'
      }
    });

    // TODO: Pošalji notifikaciju CLIENT_ADMIN-u da je tiket zatražio ponovno otvaranje

    res.status(200).json({ 
      success: true, 
      message: 'Zahtev za ponovno otvaranje je poslat. Tiket čeka odobrenje.',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri zahtevanju ponovnog otvaranja tiketa', error: error.message });
  }
};

// AGENT i SUPER_ADMIN mogu da preuzmu tiket
export const assignToSelf = async (req: any, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .populate('clientCompany', 'name type');

    if (!ticket) {
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // Samo AGENT i SUPER_ADMIN mogu da preuzmu tiket
    if (req.user.role !== 'AGENT' && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Samo AGENT i SUPER_ADMIN mogu da preuzmu tiket' });
    }

    // Proveri da li je tiket već dodeljen
    if (ticket.assignedTo) {
      return res.status(400).json({ 
        message: 'Tiket je već dodeljen. Kontaktirajte trenutnog admina.' 
      });
    }

    const oldStatus = ticket.status;
    const wasEscalated = ticket.isEscalated || false;
    
    // Dodeli tiket i automatski odobri (status → OPEN)
    ticket.assignedTo = req.user.id;
    
    // Ako je status PENDING_APPROVAL ili REJECTED, automatski ga promeni u OPEN
    if (ticket.status === TicketStatus.PENDING_APPROVAL || ticket.status === TicketStatus.REJECTED) {
      ticket.status = TicketStatus.OPEN;
    }
    
    // Resetuj escalation flag nakon što neko preuzme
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
        note: 'Tiket preuzet',
        wasEscalated: wasEscalated
      }
    });

    // Ako je bio eskaliran, loguj ESCALATION_APPROVED umesto APPROVED
    if (wasEscalated && oldStatus !== ticket.status) {
      await logActivity({
        ticketId: ticket._id,
        activityType: ActivityType.ESCALATION_APPROVED,
        performedBy: req.user.id,
        details: {
          oldStatus: oldStatus,
          newStatus: ticket.status,
          note: 'Eskalacija odobrena'
        }
      });
    } 
    // Ako nije bio eskaliran ali je status promenjen, loguj obično APPROVED
    else if (!wasEscalated && oldStatus !== ticket.status) {
      await logActivity({
        ticketId: ticket._id,
        activityType: ActivityType.APPROVED,
        performedBy: req.user.id,
        details: {
          oldStatus: oldStatus,
          newStatus: ticket.status,
          note: 'Tiket odobren pri preuzimanju'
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
      console.error('❌ Greška pri slanju email-a:', emailError);
    }

    res.status(200).json({ 
      success: true, 
      message: 'Tiket je uspešno preuzet',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri preuzimanju tiketa', error: error.message });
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
      return res.status(404).json({ message: 'Tiket nije pronađen' });
    }

    // Samo AGENT može da eskalira
    if (req.user.role !== 'AGENT') {
      return res.status(403).json({ message: 'Samo AGENT može da eskalira tikete' });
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
        note: 'Tiket eskaliran ka SUPER_ADMIN-u'
      }
    });

    // TODO: Pošalji notifikaciju SUPER_ADMIN-ima da je tiket eskaliran

    res.status(200).json({ 
      success: true, 
      message: 'Tiket je eskaliran ka SUPER_ADMIN-u. Sačekajte da neko od njih preuzme tiket.',
      ticket: populatedTicket 
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri eskalaciji tiketa', error: error.message });
  }
}; 