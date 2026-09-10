import { ICompany } from '../models/Company';

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const CLIENT_BILLING_KEYS = ['contactName', 'hourlyRate', 'currency', 'taxId'] as const;

const ISSUER_BILLING_KEYS = [
  ...CLIENT_BILLING_KEYS,
  'issuer',
  'swiftCode',
  'iban',
  'cardNumber',
  'bankName',
  'correspondentBank1',
  'correspondentBank2',
  'correspondentBank3',
  'correspondentBank4',
  'correspondentBank5',
  'correspondentCountry1',
  'correspondentCountry2',
  'correspondentCountry3',
  'correspondentCountry4',
  'correspondentCountry5',
  'correspondentSwift1',
  'correspondentSwift2',
  'correspondentSwift3',
  'correspondentSwift4',
  'correspondentSwift5',
  'paymentInstructions'
] as const;

export const sanitizeBilling = (
  billing: any,
  options: { includeIssuerFields: boolean }
): Record<string, unknown> | undefined => {
  if (!billing || typeof billing !== 'object') {
    return undefined;
  }

  const keys = options.includeIssuerFields ? ISSUER_BILLING_KEYS : CLIENT_BILLING_KEYS;
  const out: Record<string, unknown> = {};

  for (const key of keys) {
    if (billing[key] === undefined) {
      continue;
    }
    if (key === 'hourlyRate') {
      out[key] = num(billing[key]);
    } else if (key === 'currency') {
      out[key] = str(billing[key]) || 'USD';
    } else {
      out[key] = str(billing[key]);
    }
  }

  return Object.keys(out).length ? out : undefined;
};

export const formatCompanyAddressLine = (company?: ICompany | null): string => {
  if (!company?.address) {
    return '';
  }
  return [
    company.address.street,
    company.address.city,
    company.address.state
  ].filter(Boolean).join(', ');
};

export const issuerDisplayName = (owner?: ICompany | null): string => {
  const billing = owner?.billing || {};
  return str(billing.issuer) || str(billing.contactName) || str(owner?.name) || '';
};

export const issuerSnapshotFromCompany = (owner: ICompany) => {
  const billing = owner.billing || {};
  return {
    issuerName: issuerDisplayName(owner),
    issuerCompany: owner.name || '',
    issuerAddress: owner.address?.street || '',
    issuerCity: owner.address?.city || '',
    issuerState: owner.address?.state || '',
    issuerCountry: owner.address?.country || '',
    issuerZipCode: owner.address?.zipCode || '',
    issuerPhone: owner.phone || '',
    issuerEmail: owner.email || 'invoices@uptimio.com',
    issuerLogoUrl: '/InvoicesImages/UptimioInvoices.svg',
    issuerSignatureUrl: '',
    issuerSwiftCode: billing.swiftCode || '',
    issuerIban: billing.iban || '',
    issuerCardNumber: billing.cardNumber || '',
    issuerBankName: billing.bankName || '',
    issuerCorrespondentBank1: billing.correspondentBank1 || '',
    issuerCorrespondentBank2: billing.correspondentBank2 || '',
    issuerCorrespondentBank3: billing.correspondentBank3 || '',
    issuerCorrespondentBank4: billing.correspondentBank4 || '',
    issuerCorrespondentBank5: billing.correspondentBank5 || '',
    issuerCorrespondentCountry1: billing.correspondentCountry1 || '',
    issuerCorrespondentCountry2: billing.correspondentCountry2 || '',
    issuerCorrespondentCountry3: billing.correspondentCountry3 || '',
    issuerCorrespondentCountry4: billing.correspondentCountry4 || '',
    issuerCorrespondentCountry5: billing.correspondentCountry5 || '',
    issuerCorrespondentSwift1: billing.correspondentSwift1 || '',
    issuerCorrespondentSwift2: billing.correspondentSwift2 || '',
    issuerCorrespondentSwift3: billing.correspondentSwift3 || '',
    issuerCorrespondentSwift4: billing.correspondentSwift4 || '',
    issuerCorrespondentSwift5: billing.correspondentSwift5 || '',
    issuerPaymentInstructions: billing.paymentInstructions || ''
  };
};

export const clientSnapshotFromCompany = (company: ICompany) => {
  const billing = company.billing || {};
  return {
    clientCompany: company._id,
    clientName: billing.contactName || company.name,
    clientEmail: company.email,
    clientCompanyName: company.name,
    clientAddress: company.address?.street || '',
    clientCity: company.address?.city || '',
    clientState: company.address?.state || '',
    clientCountry: company.address?.country || '',
    clientZipCode: company.address?.zipCode || '',
    clientPhone: company.phone || '',
    clientTaxId: billing.taxId || ''
  };
};
