import Deal from '../models/Deal';
import Ticket from '../models/Ticket';
import TimeEntry from '../models/TimeEntry';

export const SUPPORT_OVERAGE_PREFIX = 'SUPPORT_OVERAGE:';

export const supportOverageCode = (dealId: string) => `${SUPPORT_OVERAGE_PREFIX}${dealId}`;

export const isSupportOverageItem = (item: { code?: string } | null | undefined) =>
  String(item?.code || '').startsWith(SUPPORT_OVERAGE_PREFIX);

const roundHours = (seconds: number): number =>
  Math.round((seconds / 3600) * 100) / 100;

const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const findActiveSupportDeal = async (companyId: string) => {
  if (!companyId) return null;
  return Deal.findOne({
    company: companyId,
    support: true,
    status: 'ACTIVE'
  }).sort({ createdAt: 1 });
};

export const companyHourlyRate = (company: any): number =>
  Number(company?.billing?.hourlyRate || 0);

export const dealOverageRate = (deal: any, company: any): number => {
  const fromDeal = Number(deal?.overageRate || 0);
  if (fromDeal > 0) return fromDeal;
  return companyHourlyRate(company);
};

const dealStartsAt = (deal: any): Date => {
  const created = deal?.createdAt ? new Date(deal.createdAt) : new Date(0);
  if (deal?.kind === 'ONE_TIME') return created;
  return startOfMonth(created);
};

const periodLabel = (deal: any, now = new Date()) => {
  if (deal?.kind === 'ONE_TIME') {
    return 'All time';
  }
  return now.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};

const ticketIdsForCompany = async (companyId: string) => {
  const tickets = await Ticket.find({ clientCompany: companyId }).select('_id');
  return tickets.map((ticket) => ticket._id);
};

const billableEntriesInRange = async (
  ticketIds: any[],
  from?: Date | null,
  to?: Date | null
) => {
  const filter: Record<string, unknown> = {
    ticket: { $in: ticketIds },
    billable: true
  };
  if (from || to) {
    const startTime: Record<string, Date> = {};
    if (from) startTime.$gte = from;
    if (to) startTime.$lt = to;
    filter.startTime = startTime;
  }
  return TimeEntry.find(filter)
    .populate('ticket', 'ticketNumber title')
    .sort({ startTime: 1, createdAt: 1 });
};

type OverageBucket = { ticketNumber: string; title: string; seconds: number };

const addOverage = (buckets: Map<string, OverageBucket>, entry: any, seconds: number) => {
  if (seconds <= 0) return;
  const ticket: any = entry.ticket;
  if (!ticket?._id) return;
  const key = String(ticket._id);
  const current = buckets.get(key) || {
    ticketNumber: ticket.ticketNumber || 'Ticket',
    title: ticket.title || '',
    seconds: 0
  };
  current.seconds += seconds;
  buckets.set(key, current);
};

const allocateEntries = (
  entries: any[],
  includedHours: number,
  unbilledIds?: Set<string>
) => {
  let remaining = Math.max(0, Math.round(Number(includedHours || 0) * 3600));
  let usedSeconds = 0;
  let coveredSeconds = 0;
  let overageSeconds = 0;
  const overageBuckets = new Map<string, OverageBucket>();

  for (const entry of entries) {
    const seconds = Math.max(0, Number(entry.durationSeconds || 0));
    if (!seconds) continue;
    usedSeconds += seconds;
    const unbilled = !unbilledIds || unbilledIds.has(String(entry._id));

    if (remaining >= seconds) {
      remaining -= seconds;
      if (unbilled) coveredSeconds += seconds;
      continue;
    }

    if (remaining > 0) {
      if (unbilled) coveredSeconds += remaining;
      const extra = seconds - remaining;
      remaining = 0;
      if (unbilled) {
        overageSeconds += extra;
        addOverage(overageBuckets, entry, extra);
      }
      continue;
    }

    if (unbilled) {
      overageSeconds += seconds;
      addOverage(overageBuckets, entry, seconds);
    }
  }

  return {
    usedSeconds,
    coveredSeconds,
    overageSeconds,
    remainingSeconds: remaining,
    overageBuckets
  };
};

const overageItems = (
  deal: any,
  buckets: Map<string, OverageBucket>,
  unitPrice: number
) =>
  Array.from(buckets.values())
    .filter((row) => row.seconds > 0)
    .map((row) => ({
      code: supportOverageCode(String(deal._id)),
      description: `${row.ticketNumber}: ${row.title}`,
      quantity: roundHours(row.seconds),
      unitPrice
    }));

export type SupportUsage = {
  includedHours: number;
  usedHours: number;
  coveredHours: number;
  overageHours: number;
  remainingHours: number;
  overageRate: number;
  periodLabel: string;
};

export const computeSupportUsage = async (deal: any, company?: any): Promise<SupportUsage> => {
  const includedHours = Number(deal.quantity) > 0 ? Number(deal.quantity) : 0;
  const ticketIds = await ticketIdsForCompany(String(deal.company?._id || deal.company));
  const now = new Date();
  const from = deal.kind === 'ONE_TIME' ? dealStartsAt(deal) : startOfMonth(now);
  const to = deal.kind === 'ONE_TIME' ? null : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const entries = await billableEntriesInRange(ticketIds, from, to);
  const allocated = allocateEntries(entries, includedHours);
  return {
    includedHours,
    usedHours: roundHours(allocated.usedSeconds),
    coveredHours: roundHours(allocated.coveredSeconds),
    overageHours: roundHours(allocated.overageSeconds),
    remainingHours: roundHours(allocated.remainingSeconds),
    overageRate: dealOverageRate(deal, company),
    periodLabel: periodLabel(deal, now)
  };
};

export const hourItemsFromEntries = (
  entries: any[],
  hourlyRate: number
): Array<{ code?: string; description: string; quantity: number; unitPrice: number }> => {
  const byTicket = new Map<string, OverageBucket>();
  for (const entry of entries) {
    addOverage(byTicket, entry, Number(entry.durationSeconds || 0));
  }
  return Array.from(byTicket.values()).map((row) => ({
    description: `${row.ticketNumber}: ${row.title}`,
    quantity: roundHours(row.seconds),
    unitPrice: hourlyRate
  }));
};

export const resolveHourItemsForCompany = async (
  company: any,
  unbilledEntries: any[]
) => {
  const companyId = String(company?._id || '');
  const companyRate = companyHourlyRate(company);
  const deal = await findActiveSupportDeal(companyId);

  if (!deal) {
    const items = hourItemsFromEntries(unbilledEntries, companyRate);
    return {
      items,
      hourlyRate: companyRate,
      missingRate: items.length > 0 && companyRate <= 0,
      missingRateReason:
        items.length > 0 && companyRate <= 0
          ? 'Set an hourly rate on this company before generating from hours'
          : '',
      support: null as SupportUsage | null,
      billedHours: items.reduce((sum, item) => sum + item.quantity, 0)
    };
  }

  const overageRate = dealOverageRate(deal, company);
  const includedHours = Number(deal.quantity) > 0 ? Number(deal.quantity) : 0;
  const dealStart = dealStartsAt(deal);
  const unbilledIds = new Set(unbilledEntries.map((entry) => String(entry._id)));
  const beforeDeal = unbilledEntries.filter((entry) => new Date(entry.startTime) < dealStart);
  const afterDeal = unbilledEntries.filter((entry) => new Date(entry.startTime) >= dealStart);
  const ticketIds = await ticketIdsForCompany(companyId);

  const beforeItems = hourItemsFromEntries(beforeDeal, companyRate);
  const overageBuckets = new Map<string, OverageBucket>();

  const mergeOverage = (buckets: Map<string, OverageBucket>) => {
    buckets.forEach((row, key) => {
      const current = overageBuckets.get(key);
      if (current) {
        current.seconds += row.seconds;
      } else {
        overageBuckets.set(key, { ...row });
      }
    });
  };

  if (deal.kind === 'ONE_TIME') {
    const entries = await billableEntriesInRange(ticketIds, dealStart, null);
    mergeOverage(allocateEntries(entries, includedHours, unbilledIds).overageBuckets);
  } else {
    const months = new Set(afterDeal.map((entry) => monthKey(new Date(entry.startTime))));
    for (const key of months) {
      const [year, month] = key.split('-').map(Number);
      const from = new Date(year, month - 1, 1);
      const to = new Date(year, month, 1);
      const entries = await billableEntriesInRange(ticketIds, from, to);
      mergeOverage(allocateEntries(entries, includedHours, unbilledIds).overageBuckets);
    }
  }

  const overageLines = overageItems(deal, overageBuckets, overageRate);
  const items = [...beforeItems, ...overageLines];
  const billedHours = items.reduce((sum, item) => sum + item.quantity, 0);
  const needsCompanyRate = beforeItems.length > 0 && companyRate <= 0;
  const needsOverageRate = overageLines.length > 0 && overageRate <= 0;
  const usage = await computeSupportUsage(deal, company);

  return {
    items,
    hourlyRate: overageRate || companyRate,
    missingRate: needsCompanyRate || needsOverageRate,
    missingRateReason: needsOverageRate
      ? 'Set an overage hourly rate on the support deal before generating from hours'
      : needsCompanyRate
        ? 'Set an hourly rate on this company before generating from hours'
        : '',
    support: usage,
    billedHours
  };
};
