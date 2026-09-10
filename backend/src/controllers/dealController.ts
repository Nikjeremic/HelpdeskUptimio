import { Response } from 'express';
import mongoose from 'mongoose';
import Deal, { DealKind, DealStatus } from '../models/Deal';
import Company from '../models/Company';
import { companyHourlyRate, computeSupportUsage } from '../utils/supportDealHours';
import { notifyDealChange } from '../utils/notificationService';
import { deleteStoredImage, saveCompanyImage } from '../utils/imageStorage';
import { ensureCompanyHasUploadSlug } from '../utils/companyUploads';
import { issuerDisplayName } from '../utils/companyBilling';

const isSuperAdmin = (user: any): boolean => user?.role === 'SUPER_ADMIN';

const companyIdOf = (user: any): string =>
  String(user?.company?._id || user?.company || '');

const canViewDeals = (user: any): boolean =>
  isSuperAdmin(user) || (user?.role === 'CLIENT_ADMIN' && !!user?.canViewDeals);

const sanitizeDeal = (body: any, company?: any) => {
  const name = String(body?.name || '').trim();
  const notes = String(body?.notes || '').trim();
  const kind: DealKind = body?.kind === 'ONE_TIME' ? 'ONE_TIME' : 'RECURRING';
  const quantity = Number(body?.quantity);
  const unitPrice = Number(body?.unitPrice);
  const status: DealStatus = ['ACTIVE', 'PAUSED', 'ENDED'].includes(body?.status) ? body.status : 'ACTIVE';
  const support = body?.support === true || body?.support === 'true';
  const requestedRate = Number(body?.overageRate);
  const overageRate = support
    ? (Number.isFinite(requestedRate) && requestedRate > 0 ? requestedRate : companyHourlyRate(company))
    : 0;
  return {
    name,
    notes,
    kind,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,
    support,
    overageRate,
    autoInvoice: body?.autoInvoice !== false,
    status
  };
};

const assertSingleActiveSupportDeal = async (companyId: string, excludeId?: string) => {
  const filter: Record<string, unknown> = {
    company: companyId,
    support: true,
    status: 'ACTIVE'
  };
  if (excludeId) {
    filter._id = { $ne: excludeId };
  }
  const existing = await Deal.findOne(filter).select('name');
  if (existing) {
    const error: any = new Error(
      `This company already has an active support deal (${existing.name}). Pause or end it before creating another.`
    );
    error.status = 400;
    throw error;
  }
};

const withUsage = async (deal: any, company?: any) => {
  const json = typeof deal.toObject === 'function' ? deal.toObject() : deal;
  if (!json?.support) {
    return json;
  }
  return {
    ...json,
    usage: await computeSupportUsage(json, company)
  };
};

const persistClientSignature = async (deal: any, company: any, value: unknown) => {
  if (typeof value !== 'string') {
    return;
  }
  if (value === '') {
    deleteStoredImage(deal.clientSignature);
    deal.clientSignature = '';
    return;
  }
  if (!value.startsWith('data:image/')) {
    return;
  }
  const slug = await ensureCompanyHasUploadSlug(company);
  deleteStoredImage(deal.clientSignature);
  deal.clientSignature = saveCompanyImage(slug, 'files', `deal-${deal._id}-client`, value);
};

const dealCompanyPopulate =
  'name email phone address logo billing.issuer billing.contactName billing.taxId billing.hourlyRate billing.currency';

const partyFromCompany = (company: any, signerName = '') => {
  if (!company) return null;
  const address = company.address || {};
  const displayName = issuerDisplayName(company);
  return {
    companyName: company.name || '',
    displayName,
    issuer: company.billing?.issuer || '',
    contactName: company.billing?.contactName || '',
    signerName: signerName || displayName,
    email: company.email || '',
    phone: company.phone || '',
    taxId: company.billing?.taxId || '',
    street: address.street || '',
    city: address.city || '',
    state: address.state || '',
    zipCode: address.zipCode || '',
    country: address.country || '',
    logo: company.logo || ''
  };
};

export const getDeal = async (req: any, res: Response) => {
  try {
    if (!canViewDeals(req.user)) {
      return res.status(403).json({ message: 'You cannot view deals' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid deal id' });
    }

    const deal = await Deal.findById(req.params.id).populate('company', dealCompanyPopulate);
    if (!deal) {
      return res.status(404).json({ message: 'Deal not found' });
    }

    const companyId = String((deal.company as any)?._id || deal.company);
    if (!isSuperAdmin(req.user) && companyId !== companyIdOf(req.user)) {
      return res.status(403).json({ message: 'You cannot view this deal' });
    }

    const owner = await Company.findOne({ isOwner: true });
    const signerName = [req.user?.firstName, req.user?.lastName].filter(Boolean).join(' ').trim();
    res.json({
      success: true,
      data: await withUsage(deal, deal.company),
      issuer: partyFromCompany(owner, issuerDisplayName(owner) || signerName),
      client: partyFromCompany(deal.company)
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading deal' });
  }
};

export const listDeals = async (req: any, res: Response) => {
  try {
    if (!canViewDeals(req.user)) {
      return res.status(403).json({ message: 'You cannot view deals' });
    }

    const filter: Record<string, unknown> = {};
    if (!isSuperAdmin(req.user)) {
      filter.company = companyIdOf(req.user);
    } else {
      const companyId = String(req.query.companyId || '');
      if (companyId) {
        if (!mongoose.isValidObjectId(companyId)) {
          return res.status(400).json({ message: 'Invalid company id' });
        }
        filter.company = companyId;
      }
    }
    if (req.query.status) {
      filter.status = String(req.query.status);
    }

    const deals = await Deal.find(filter)
      .populate('company', 'name email billing.hourlyRate')
      .sort({ updatedAt: -1 });

    const data = await Promise.all(deals.map((deal) => withUsage(deal, deal.company)));
    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error loading deals' });
  }
};

export const createDeal = async (req: any, res: Response) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }

    const companyId = String(req.body?.company || '');
    if (!mongoose.isValidObjectId(companyId)) {
      return res.status(400).json({ message: 'Company is required' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    if (company.isOwner) {
      return res.status(400).json({ message: 'Deals cannot be attached to the owner company' });
    }

    const fields = sanitizeDeal(req.body, company);
    if (!fields.name) {
      return res.status(400).json({ message: 'Deal name is required' });
    }
    if (fields.support && fields.overageRate <= 0) {
      return res.status(400).json({ message: 'Overage hourly rate is required for a support deal' });
    }
    if (fields.support && fields.status === 'ACTIVE') {
      await assertSingleActiveSupportDeal(String(company._id));
    }

    const deal = await Deal.create({
      company: company._id,
      ...fields,
      createdBy: req.user._id
    });
    await persistClientSignature(deal, company, req.body?.clientSignature);
    await deal.save();
    const created = await Deal.findById(deal._id).populate('company', dealCompanyPopulate);
    notifyDealChange({
      companyId: String(company._id),
      dealId: String(deal._id),
      dealName: deal.name,
      actorId: String(req.user._id),
      actorEmail: req.user.email,
      action: 'created'
    }).catch(() => undefined);
    res.status(201).json({ success: true, data: await withUsage(created, company) });
  } catch (error: any) {
    res.status(error.status || 500).json({ message: error.message || 'Error creating deal' });
  }
};

export const updateDeal = async (req: any, res: Response) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid deal id' });
    }

    const deal = await Deal.findById(req.params.id);
    if (!deal) {
      return res.status(404).json({ message: 'Deal not found' });
    }

    if (req.body?.company && mongoose.isValidObjectId(req.body.company)) {
      const nextCompany = await Company.findById(req.body.company);
      if (!nextCompany || nextCompany.isOwner) {
        return res.status(400).json({ message: 'Invalid company for this deal' });
      }
      deal.company = nextCompany._id as mongoose.Types.ObjectId;
    }

    const company = await Company.findById(deal.company);
    const fields = sanitizeDeal({ ...deal.toObject(), ...req.body }, company);
    if (!fields.name) {
      return res.status(400).json({ message: 'Deal name is required' });
    }
    if (fields.support && fields.overageRate <= 0) {
      return res.status(400).json({ message: 'Overage hourly rate is required for a support deal' });
    }
    if (fields.support && fields.status === 'ACTIVE') {
      await assertSingleActiveSupportDeal(String(deal.company), String(deal._id));
    }

    deal.name = fields.name;
    deal.notes = fields.notes;
    deal.kind = fields.kind;
    deal.quantity = fields.quantity;
    deal.unitPrice = fields.unitPrice;
    deal.support = fields.support;
    deal.overageRate = fields.overageRate;
    deal.autoInvoice = fields.autoInvoice;
    deal.status = fields.status;
    await persistClientSignature(deal, company, req.body?.clientSignature);
    await deal.save();

    const updated = await Deal.findById(deal._id).populate('company', dealCompanyPopulate);
    notifyDealChange({
      companyId: String(deal.company),
      dealId: String(deal._id),
      dealName: deal.name,
      actorId: String(req.user._id),
      actorEmail: req.user.email,
      action: 'updated'
    }).catch(() => undefined);
    res.json({ success: true, data: await withUsage(updated, company) });
  } catch (error: any) {
    res.status(error.status || 500).json({ message: error.message || 'Error updating deal' });
  }
};

export const deleteDeal = async (req: any, res: Response) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: 'Admin access required' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid deal id' });
    }
    const deal = await Deal.findByIdAndDelete(req.params.id);
    if (!deal) {
      return res.status(404).json({ message: 'Deal not found' });
    }
    deleteStoredImage(deal.clientSignature);
    notifyDealChange({
      companyId: String(deal.company),
      dealId: String(deal._id),
      dealName: deal.name,
      actorId: String(req.user._id),
      actorEmail: req.user.email,
      action: 'deleted'
    }).catch(() => undefined);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Error deleting deal' });
  }
};
