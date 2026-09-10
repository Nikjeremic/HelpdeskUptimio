import { Response } from 'express';
import mongoose from 'mongoose';
import Invoice from '../models/Invoice';
import Company from '../models/Company';
import Ticket from '../models/Ticket';
import TimeEntry from '../models/TimeEntry';
import {
  clientSnapshotFromCompany,
  issuerSnapshotFromCompany
} from '../utils/companyBilling';
import {
  sendInvoiceCreatedEmail,
  sendInvoiceReminderEmail,
  sendPaymentConfirmationEmail
} from '../utils/invoiceEmail';
import {
  PROJECTS_MONTHLY_FEE,
  resolveProjectsMonthlyFee
} from '../utils/projectsBilling';
import { resolveDealsForInvoice } from '../utils/dealsBilling';
import { resolveHourItemsForCompany } from '../utils/supportDealHours';
import { notifyInvoiceChange } from '../utils/notificationService';

const ALLOWED_PAYMENT_METHODS = [
  'Payoneer',
  'Western Union',
  'Zelle',
  'Credit Card',
  'Authorize.net',
  'Paypal',
  'Manual'
];

const companyIdOf = (user: any): string =>
  String(user?.company?._id || user?.company || '');

const isSuperAdmin = (user: any): boolean => user?.role === 'SUPER_ADMIN';

const canManageInvoices = (user: any): boolean => isSuperAdmin(user);

const canViewInvoice = (user: any, invoice: any): boolean => {
  if (isSuperAdmin(user)) {
    return true;
  }
  if (user?.role === 'CLIENT_ADMIN' && user?.canViewInvoices) {
    return String(invoice.clientCompany || '') === companyIdOf(user)
      || invoice.clientEmail === user.email;
  }
  return false;
};

const nextInvoiceNumber = async (): Promise<{ invoiceNumber: number; invoiceNumberStr: string }> => {
  const last = await Invoice.findOne({}, { invoiceNumber: 1 }).sort({ invoiceNumber: -1 });
  const invoiceNumber = last?.invoiceNumber ? last.invoiceNumber + 1 : 1;
  return {
    invoiceNumber,
    invoiceNumberStr: `INV-${invoiceNumber.toString().padStart(6, '0')}`
  };
};

const getOwnerCompany = async () => {
  const owner = await Company.findOne({ isOwner: true });
  if (!owner) {
    throw new Error('Owner company is not configured');
  }
  return owner;
};

export const getIssuerProfile = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const owner = await getOwnerCompany();
    res.status(200).json({
      success: true,
      data: {
        ...issuerSnapshotFromCompany(owner),
        hourlyRate: owner.billing?.hourlyRate || 0,
        currency: owner.billing?.currency || 'USD'
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading issuer profile' });
  }
};

export const getInvoices = async (req: any, res: Response) => {
  try {
    const search = String(req.query.search || req.query.q || '').trim();
    const filter: Record<string, unknown> = {};

    if (!isSuperAdmin(req.user)) {
      if (req.user.role !== 'CLIENT_ADMIN' || !req.user.canViewInvoices) {
        return res.status(403).json({ message: 'You cannot view invoices' });
      }
      filter.$or = [
        { clientCompany: companyIdOf(req.user) },
        { clientEmail: req.user.email }
      ];
    }

    if (search) {
      const searchFilter = {
        $or: [
          { invoiceNumberStr: { $regex: search, $options: 'i' } },
          { clientName: { $regex: search, $options: 'i' } },
          { clientEmail: { $regex: search, $options: 'i' } },
          { clientCompanyName: { $regex: search, $options: 'i' } }
        ]
      };
      filter.$and = filter.$or ? [{ $or: filter.$or }, searchFilter] : [searchFilter];
      delete filter.$or;
    }

    const invoices = await Invoice.find(filter).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: invoices });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching invoices', error: error.message });
  }
};

export const getInvoice = async (req: any, res: Response) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    if (req.user && !canViewInvoice(req.user, invoice) && !canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }
    res.status(200).json({ success: true, data: invoice });
  } catch (error: any) {
    if (error?.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid invoice id' });
    }
    res.status(500).json({ message: 'Error fetching invoice', error: error.message });
  }
};

const buildInvoicePayload = async (req: any, source: 'MANUAL' | 'HOURS') => {
  const owner = await getOwnerCompany();
  const issuer = issuerSnapshotFromCompany(owner);
  const body = req.body || {};

  let client = {
    clientCompany: body.clientCompany || null,
    clientName: body.clientName,
    clientEmail: body.clientEmail,
    clientCompanyName: body.clientCompanyName || body.clientCompanyLabel || '',
    clientAddress: body.clientAddress || '',
    clientCity: body.clientCity || '',
    clientState: body.clientState || '',
    clientCountry: body.clientCountry || '',
    clientZipCode: body.clientZipCode || '',
    clientPhone: body.clientPhone || '',
    clientTaxId: body.clientTaxId || ''
  };

  if (body.clientCompany) {
    const company = await Company.findById(body.clientCompany);
    if (!company) {
      throw Object.assign(new Error('Company not found'), { status: 404 });
    }
    client = {
      ...clientSnapshotFromCompany(company),
      clientName: body.clientName || clientSnapshotFromCompany(company).clientName,
      clientEmail: body.clientEmail || company.email,
      clientCompanyName: body.clientCompanyName || company.name,
      clientAddress: body.clientAddress ?? company.address?.street ?? '',
      clientCity: body.clientCity ?? company.address?.city ?? '',
      clientState: body.clientState ?? company.address?.state ?? '',
      clientCountry: body.clientCountry ?? company.address?.country ?? '',
      clientZipCode: body.clientZipCode ?? company.address?.zipCode ?? '',
      clientPhone: body.clientPhone ?? company.phone ?? '',
      clientTaxId: body.clientTaxId ?? company.billing?.taxId ?? ''
    };
  }

  if (!client.clientName || !client.clientEmail) {
    throw Object.assign(new Error('Client name and email are required'), { status: 400 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  const amount = items.reduce(
    (sum: number, item: any) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0),
    0
  );

  if (!body.dueDate) {
    throw Object.assign(new Error('Due date is required'), { status: 400 });
  }

  const { invoiceNumber, invoiceNumberStr } = await nextInvoiceNumber();

  return {
    ...issuer,
    issuerSwiftCode: body.issuerSwiftCode ?? issuer.issuerSwiftCode,
    issuerIban: body.issuerIban ?? issuer.issuerIban,
    issuerCardNumber: body.issuerCardNumber ?? issuer.issuerCardNumber,
    ...client,
    items,
    amount: body.amount != null ? Number(body.amount) : amount,
    currency: body.currency || owner.billing?.currency || 'USD',
    notes: body.notes || '',
    description: body.description || '',
    dueDate: body.dueDate,
    reminderEnabled: !!body.reminderEnabled,
    reminderIntervalDays: body.reminderEnabled ? (body.reminderIntervalDays || 1) : 7,
    reminderHour: body.reminderHour ?? null,
    reminderMinute: body.reminderMinute ?? null,
    invoiceNumber,
    invoiceNumberStr,
    source,
    createdBy: req.user._id
  };
};

export const createInvoice = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required to create invoices' });
    }

    const payload = await buildInvoicePayload(req, 'MANUAL');
    const invoice = await Invoice.create(payload);
    sendInvoiceCreatedEmail(invoice.clientEmail, String(invoice._id), invoice.clientName);
    notifyInvoiceChange({
      companyId: invoice.clientCompany ? String(invoice.clientCompany) : undefined,
      invoiceId: String(invoice._id),
      invoiceLabel: invoice.invoiceNumberStr || 'invoice',
      actorId: String(req.user._id),
      action: 'created'
    }).catch(() => undefined);
    res.status(201).json({ success: true, data: invoice });
  } catch (error: any) {
    res.status(error.status || 500).json({ message: error.message || 'Error creating invoice' });
  }
};

const unbilledEntriesForCompany = async (companyId: string, from?: string, to?: string) => {
  const tickets = await Ticket.find({ clientCompany: companyId }).select('_id ticketNumber title');
  const ticketIds = tickets.map((ticket) => ticket._id);

  const filter: Record<string, unknown> = {
    ticket: { $in: ticketIds },
    billable: true,
    $or: [{ invoice: { $exists: false } }, { invoice: null }]
  };

  if (from || to) {
    const startTime: Record<string, Date> = {};
    if (from) startTime.$gte = new Date(from);
    if (to) startTime.$lte = new Date(to);
    filter.startTime = startTime;
  }

  const entries = await TimeEntry.find(filter)
    .populate('ticket', 'ticketNumber title')
    .populate('agent', 'firstName lastName')
    .sort({ startTime: 1 });

  return { tickets, entries };
};

const withAddonItems = async (
  company: any,
  items: Array<{ code?: string; description: string; quantity: number; unitPrice: number; amount?: number }>
) => {
  const projectsFee = await resolveProjectsMonthlyFee(company);
  const deals = await resolveDealsForInvoice(String(company._id), { autoOnly: true });
  const nextItems = [...items];
  if (projectsFee.item) {
    nextItems.push({
      ...projectsFee.item,
      amount: PROJECTS_MONTHLY_FEE
    });
  }
  for (const item of deals.items) {
    nextItems.push({
      ...item,
      amount: Math.round(item.quantity * item.unitPrice * 100) / 100
    });
  }
  const amount = Math.round(
    nextItems.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0), 0) * 100
  ) / 100;
  return { items: nextItems, amount, projectsFee, deals };
};

export const previewHoursInvoice = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }

    const companyId = String(req.query.companyId || '');
    if (!mongoose.isValidObjectId(companyId)) {
      return res.status(400).json({ message: 'companyId is required' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const { entries } = await unbilledEntriesForCompany(
      companyId,
      req.query.from as string | undefined,
      req.query.to as string | undefined
    );

    const hours = await resolveHourItemsForCompany(company, entries);
    const hourItems = hours.items;
    const { items, amount, projectsFee, deals } = await withAddonItems(
      company,
      hourItems.map((row) => ({
        ...row,
        amount: Math.round(row.quantity * row.unitPrice * 100) / 100
      }))
    );

    const totalHours = entries.reduce((sum, entry) => sum + (entry.durationSeconds || 0), 0);

    res.status(200).json({
      success: true,
      data: {
        company: clientSnapshotFromCompany(company),
        hourlyRate: hours.hourlyRate,
        currency: company.billing?.currency || 'USD',
        entryCount: entries.length,
        totalHours: Math.round((totalHours / 3600) * 100) / 100,
        billedHours: hours.billedHours,
        amount,
        items,
        missingRate: hours.missingRate,
        missingRateReason: hours.missingRateReason,
        support: hours.support,
        projectsFee: {
          eligible: projectsFee.eligible,
          included: Boolean(projectsFee.item),
          alreadyBilled: projectsFee.alreadyBilled,
          amount: PROJECTS_MONTHLY_FEE
        },
        deals: {
          included: deals.items.length,
          skipped: deals.skipped
        }
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error previewing hours', error: error.message });
  }
};

export const createInvoiceFromHours = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required to create invoices' });
    }

    const { companyId, from, to, dueDate, notes, description, reminderEnabled, reminderHour, reminderMinute } = req.body || {};
    if (!mongoose.isValidObjectId(companyId)) {
      return res.status(400).json({ message: 'companyId is required' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const { entries } = await unbilledEntriesForCompany(companyId, from, to);
    const hours = await resolveHourItemsForCompany(company, entries);
    const hourItems = hours.items;
    const { items, amount, projectsFee, deals } = await withAddonItems(company, hourItems);

    if (hours.missingRate) {
      return res.status(400).json({ message: hours.missingRateReason || 'Hourly rate is missing' });
    }
    if (items.length === 0) {
      return res.status(400).json({
        message: (projectsFee.eligible && projectsFee.alreadyBilled) || deals.skipped
          ? 'No unbilled hours, and this month’s add-ons were already invoiced'
          : 'No unbilled hours or deals for this company in the selected period'
      });
    }

    const owner = await getOwnerCompany();
    const { invoiceNumber, invoiceNumberStr } = await nextInvoiceNumber();
    const hasHourItems = hourItems.length > 0;
    const fallbackDescription = hasHourItems
      ? `Support hours through ${new Date().toLocaleDateString('en-US')}`
      : (projectsFee.item ? 'Uptimio Projects — monthly' : 'Agreed deals');

    const invoice = await Invoice.create({
      ...issuerSnapshotFromCompany(owner),
      ...clientSnapshotFromCompany(company),
      items: items.map((item) => ({
        code: item.code || '',
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice
      })),
      amount,
      currency: company.billing?.currency || 'USD',
      notes: notes || '',
      description: description || fallbackDescription,
      dueDate: dueDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      reminderEnabled: !!reminderEnabled,
      reminderIntervalDays: reminderEnabled ? 1 : 7,
      reminderHour: reminderHour ?? null,
      reminderMinute: reminderMinute ?? null,
      invoiceNumber,
      invoiceNumberStr,
      source: 'HOURS',
      createdBy: req.user._id
    });

    if (entries.length > 0) {
      await TimeEntry.updateMany(
        { _id: { $in: entries.map((entry) => entry._id) } },
        { $set: { invoice: invoice._id } }
      );
    }

    sendInvoiceCreatedEmail(invoice.clientEmail, String(invoice._id), invoice.clientName);
    notifyInvoiceChange({
      companyId: String(company._id),
      invoiceId: String(invoice._id),
      invoiceLabel: invoice.invoiceNumberStr || 'invoice',
      actorId: String(req.user._id),
      action: 'created'
    }).catch(() => undefined);
    res.status(201).json({ success: true, data: invoice });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error creating invoice from hours' });
  }
};

export const markInvoicePaid = async (req: any, res: Response) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    if (!canViewInvoice(req.user, invoice) && !canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (invoice.isPaid) {
      return res.json({ success: true, data: invoice });
    }

    const paymentMethod = ALLOWED_PAYMENT_METHODS.includes(req.body?.paymentMethod)
      ? req.body.paymentMethod
      : 'Manual';

    invoice.isPaid = true;
    invoice.paymentMethod = paymentMethod;
    invoice.paidAt = new Date();
    await invoice.save();

    sendPaymentConfirmationEmail(invoice.clientEmail, String(invoice._id), invoice.clientName);
    notifyInvoiceChange({
      companyId: invoice.clientCompany ? String(invoice.clientCompany) : undefined,
      invoiceId: String(invoice._id),
      invoiceLabel: invoice.invoiceNumberStr || 'invoice',
      actorId: String(req.user._id),
      action: 'paid'
    }).catch(() => undefined);
    res.json({ success: true, data: invoice });
  } catch (error: any) {
    if (error?.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid invoice id' });
    }
    res.status(500).json({ message: 'Error updating invoice', error: error.message });
  }
};

export const updateInvoiceReminder = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }

    const { enabled, intervalDays, hour, minute } = req.body || {};
    const update: Record<string, unknown> = {};
    if (enabled !== undefined) update.reminderEnabled = !!enabled;
    if (intervalDays !== undefined) update.reminderIntervalDays = Number(intervalDays || 1);
    if (hour !== undefined) {
      update.reminderHour = hour === null ? null : Math.max(0, Math.min(23, Number(hour)));
    }
    if (minute !== undefined) {
      update.reminderMinute = minute === null ? null : Math.max(0, Math.min(59, Number(minute)));
    }

    const invoice = await Invoice.findByIdAndUpdate(req.params.id, { $set: update }, { new: true });
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    res.json({ success: true, data: invoice });
  } catch (error: any) {
    res.status(500).json({ message: 'Error updating reminder', error: error.message });
  }
};

export const sendInvoiceReminder = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    await sendInvoiceReminderEmail(invoice.clientEmail, String(invoice._id), invoice.clientName);
    invoice.lastReminderAt = new Date();
    await invoice.save();
    res.json({ success: true, message: 'Reminder sent' });
  } catch (error: any) {
    res.status(500).json({ message: 'Error sending reminder', error: error.message });
  }
};

export const deleteInvoice = async (req: any, res: Response) => {
  try {
    if (!canManageInvoices(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const invoice = await Invoice.findByIdAndDelete(req.params.id);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    await TimeEntry.updateMany({ invoice: invoice._id }, { $unset: { invoice: 1 } });
    res.json({ success: true, message: 'Invoice deleted' });
  } catch (error: any) {
    res.status(500).json({ message: 'Error deleting invoice', error: error.message });
  }
};
