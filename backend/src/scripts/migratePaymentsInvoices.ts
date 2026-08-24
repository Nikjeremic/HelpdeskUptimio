import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const paymentsEnv = dotenv.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../../uptiomio/.env'))
);

const PAYMENTS_URI = paymentsEnv.MONGODB_URI || '';
const HELPDESK_URI = process.env.MONGODB_URI || '';

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const emailKey = (value: unknown): string => str(value).toLowerCase();

async function main() {
  if (!PAYMENTS_URI || !HELPDESK_URI) {
    throw new Error('Missing Payments or Helpdesk MongoDB URI in .env files');
  }

  const payments = await mongoose.createConnection(PAYMENTS_URI).asPromise();
  const helpdesk = await mongoose.createConnection(HELPDESK_URI).asPromise();

  const sourceInvoices = await payments.collection('invoices').find({}).toArray();
  const companies = await helpdesk.collection('companies').find({}).toArray();
  const superAdmin = await helpdesk.collection('users').findOne({ role: 'SUPER_ADMIN' });
  const existingInvoices = await helpdesk.collection('invoices').find(
    {},
    { projection: { _id: 1, invoiceNumber: 1, invoiceNumberStr: 1 } }
  ).toArray();

  if (!superAdmin?._id) {
    throw new Error('Helpdesk SUPER_ADMIN is missing');
  }

  const owner = companies.find((company) => company.isOwner);
  const companiesByEmail = new Map(
    companies.map((company) => [emailKey(company.email), company])
  );
  const companiesByName = new Map(
    companies.map((company) => [str(company.name).toLowerCase(), company])
  );
  const existingIds = new Set(existingInvoices.map((invoice) => String(invoice._id)));
  const existingNumbers = new Set(
    existingInvoices
      .map((invoice) => invoice.invoiceNumber)
      .filter((value) => typeof value === 'number')
  );
  const existingNumberStrs = new Set(
    existingInvoices.map((invoice) => invoice.invoiceNumberStr).filter(Boolean)
  );

  const clientsByEmail = new Map<string, {
    email: string;
    name: string;
    companyName: string;
    address: string;
    country: string;
    zipCode: string;
    phone: string;
  }>();

  for (const invoice of sourceInvoices) {
    const email = emailKey(invoice.clientEmail);
    if (!email) {
      continue;
    }
    const previous = clientsByEmail.get(email);
    clientsByEmail.set(email, {
      email,
      name: str(invoice.clientName) || previous?.name || '',
      companyName: str(invoice.clientCompany) || previous?.companyName || str(invoice.clientName),
      address: str(invoice.clientAddress) || previous?.address || '',
      country: str(invoice.clientCountry) || previous?.country || '',
      zipCode: str(invoice.clientZipCode) || previous?.zipCode || '',
      phone: str(invoice.clientPhone) || previous?.phone || ''
    });
  }

  const companyIdByEmail = new Map<string, mongoose.Types.ObjectId>();
  const createdCompanies: string[] = [];

  for (const client of clientsByEmail.values()) {
    const existing =
      companiesByEmail.get(client.email)
      || companiesByName.get(client.companyName.toLowerCase());

    if (existing?._id) {
      companyIdByEmail.set(client.email, existing._id);
      continue;
    }

    const now = new Date();
    const inserted = await helpdesk.collection('companies').insertOne({
      name: client.companyName,
      type: 'CLIENT',
      isOwner: false,
      parentCompany: owner?._id || null,
      email: client.email,
      phone: client.phone,
      address: {
        street: client.address,
        city: '',
        state: '',
        country: client.country,
        zipCode: client.zipCode
      },
      status: 'ACTIVE',
      billing: {
        contactName: client.name,
        hourlyRate: 0,
        currency: 'USD',
        taxId: ''
      },
      createdAt: now,
      updatedAt: now
    });
    companyIdByEmail.set(client.email, inserted.insertedId);
    createdCompanies.push(`${client.companyName} <${client.email}>`);
  }

  const docs = [];
  const skipped: string[] = [];

  for (const invoice of sourceInvoices) {
    const numberLabel = invoice.invoiceNumberStr || invoice.invoiceNumber || String(invoice._id);
    if (
      existingIds.has(String(invoice._id))
      || existingNumbers.has(invoice.invoiceNumber)
      || existingNumberStrs.has(invoice.invoiceNumberStr)
    ) {
      skipped.push(String(numberLabel));
      continue;
    }

    const email = emailKey(invoice.clientEmail);
    docs.push({
      _id: invoice._id,
      issuerName: str(invoice.issuerName) || 'Uptimio',
      issuerCompany: str(invoice.issuerCompany) || 'Uptimio',
      issuerAddress: str(invoice.issuerAddress),
      issuerCity: str(invoice.issuerCity),
      issuerState: str(invoice.issuerState),
      issuerCountry: str(invoice.issuerCountry),
      issuerZipCode: str(invoice.issuerZipCode),
      issuerPhone: str(invoice.issuerPhone),
      issuerEmail: str(invoice.issuerEmail) || 'invoices@uptimio.com',
      issuerLogoUrl: str(invoice.issuerLogoUrl),
      issuerSignatureUrl: str(invoice.issuerSignatureUrl),
      issuerSwiftCode: str(invoice.issuerSwiftCode),
      issuerIban: str(invoice.issuerIban),
      issuerCardNumber: str(invoice.issuerCardNumber),
      issuerBankName: str(invoice.issuerBankName),
      issuerCorrespondentBank1: str(invoice.issuerCorrespondentBank1),
      issuerCorrespondentBank2: str(invoice.issuerCorrespondentBank2),
      issuerCorrespondentBank3: str(invoice.issuerCorrespondentBank3),
      issuerCorrespondentBank4: str(invoice.issuerCorrespondentBank4),
      issuerCorrespondentBank5: str(invoice.issuerCorrespondentBank5),
      issuerCorrespondentCountry1: str(invoice.issuerCorrespondentCountry1),
      issuerCorrespondentCountry2: str(invoice.issuerCorrespondentCountry2),
      issuerCorrespondentCountry3: str(invoice.issuerCorrespondentCountry3),
      issuerCorrespondentCountry4: str(invoice.issuerCorrespondentCountry4),
      issuerCorrespondentCountry5: str(invoice.issuerCorrespondentCountry5),
      issuerCorrespondentSwift1: str(invoice.issuerCorrespondentSwift1),
      issuerCorrespondentSwift2: str(invoice.issuerCorrespondentSwift2),
      issuerCorrespondentSwift3: str(invoice.issuerCorrespondentSwift3),
      issuerCorrespondentSwift4: str(invoice.issuerCorrespondentSwift4),
      issuerCorrespondentSwift5: str(invoice.issuerCorrespondentSwift5),
      issuerPaymentInstructions: str(invoice.issuerPaymentInstructions),
      clientCompany: companyIdByEmail.get(email) || null,
      clientName: str(invoice.clientName),
      clientEmail: email,
      clientCompanyName: str(invoice.clientCompany),
      clientAddress: str(invoice.clientAddress),
      clientCity: str(invoice.clientCity),
      clientState: str(invoice.clientState),
      clientCountry: str(invoice.clientCountry),
      clientZipCode: str(invoice.clientZipCode),
      clientPhone: str(invoice.clientPhone),
      clientTaxId: str(invoice.clientTaxId),
      items: Array.isArray(invoice.items) ? invoice.items : [],
      amount: Number(invoice.amount) || 0,
      currency: str(invoice.currency) || 'USD',
      notes: str(invoice.notes),
      description: str(invoice.description),
      dueDate: invoice.dueDate,
      isPaid: Boolean(invoice.isPaid),
      paidAt: invoice.paidAt || null,
      paymentMethod: invoice.paymentMethod || null,
      invoiceNumber: invoice.invoiceNumber,
      invoiceNumberStr: invoice.invoiceNumberStr,
      source: 'MANUAL',
      reminderEnabled: Boolean(invoice.reminderEnabled),
      reminderIntervalDays: Number(invoice.reminderIntervalDays) || 7,
      reminderHour: invoice.reminderHour ?? null,
      reminderMinute: invoice.reminderMinute ?? null,
      lastReminderAt: invoice.lastReminderAt || null,
      createdBy: superAdmin._id,
      createdAt: invoice.createdAt || new Date(),
      updatedAt: invoice.updatedAt || invoice.createdAt || new Date()
    });
  }

  if (docs.length) {
    await helpdesk.collection('invoices').insertMany(docs, { ordered: false });
  }

  const inserted = await helpdesk.collection('invoices').find({}).toArray();
  console.log(JSON.stringify({
    source: sourceInvoices.length,
    createdCompanies,
    inserted: docs.length,
    skipped,
    helpdeskPaid: inserted.filter((invoice) => invoice.isPaid).length,
    helpdeskUnpaid: inserted.filter((invoice) => !invoice.isPaid).length,
    unpaid: inserted
      .filter((invoice) => !invoice.isPaid)
      .map((invoice) => ({
        number: invoice.invoiceNumberStr,
        client: invoice.clientCompanyName || invoice.clientName,
        amount: invoice.amount
      }))
  }, null, 2));

  await payments.close();
  await helpdesk.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
