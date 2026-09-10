import Invoice from '../models/Invoice';
import Deal from '../models/Deal';

export const DEAL_CODE_PREFIX = 'DEAL:';

export const dealItemCode = (dealId: string): string => `${DEAL_CODE_PREFIX}${dealId}`;

export const isDealItem = (item: { code?: string } | null | undefined): boolean =>
  String(item?.code || '').startsWith(DEAL_CODE_PREFIX);

export const dealToInvoiceItem = (deal: any) => ({
  code: dealItemCode(String(deal._id)),
  description: deal.kind === 'RECURRING' ? `${deal.name} — monthly` : deal.name,
  quantity: Number(deal.quantity) > 0 ? Number(deal.quantity) : 1,
  unitPrice: Number(deal.unitPrice) || 0
});

const startOfMonth = (date = new Date()) => {
  const start = new Date(date);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  return start;
};

export const billedDealCodes = async (
  companyId: string,
  options: { thisMonthOnly: boolean }
): Promise<Set<string>> => {
  const filter: Record<string, unknown> = {
    clientCompany: companyId,
    'items.code': { $regex: `^${DEAL_CODE_PREFIX}` }
  };
  if (options.thisMonthOnly) {
    const start = startOfMonth();
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    filter.createdAt = { $gte: start, $lt: end };
  }
  const invoices = await Invoice.find(filter).select('items.code');
  const codes = new Set<string>();
  for (const invoice of invoices) {
    for (const item of invoice.items || []) {
      if (isDealItem(item) && item.code) {
        codes.add(item.code);
      }
    }
  }
  return codes;
};

export const resolveDealsForInvoice = async (
  companyId: string,
  options: { autoOnly: boolean }
) => {
  if (!companyId) {
    return { items: [] as ReturnType<typeof dealToInvoiceItem>[], skipped: 0 };
  }

  const deals = await Deal.find({
    company: companyId,
    status: 'ACTIVE',
    ...(options.autoOnly ? { autoInvoice: true } : {})
  }).sort({ name: 1 });

  const billedThisMonth = await billedDealCodes(companyId, { thisMonthOnly: true });
  const billedEver = options.autoOnly
    ? await billedDealCodes(companyId, { thisMonthOnly: false })
    : billedThisMonth;

  const items: ReturnType<typeof dealToInvoiceItem>[] = [];
  let skipped = 0;

  for (const deal of deals) {
    const code = dealItemCode(String(deal._id));
    const alreadyBilled = deal.kind === 'ONE_TIME' ? billedEver.has(code) : billedThisMonth.has(code);
    if (alreadyBilled) {
      skipped += 1;
      continue;
    }
    items.push(dealToInvoiceItem(deal));
  }

  return { items, skipped };
};
