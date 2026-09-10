import mongoose, { Schema, Document } from 'mongoose';

export type InvoiceSource = 'MANUAL' | 'HOURS';

export interface IInvoiceItem {
  code?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface IInvoice extends Document {
  issuerName: string;
  issuerCompany: string;
  issuerAddress: string;
  issuerCity: string;
  issuerState: string;
  issuerCountry: string;
  issuerZipCode: string;
  issuerPhone: string;
  issuerEmail: string;
  issuerLogoUrl: string;
  issuerSignatureUrl: string;
  issuerSwiftCode: string;
  issuerIban: string;
  issuerCardNumber: string;
  issuerBankName: string;
  issuerCorrespondentBank1: string;
  issuerCorrespondentBank2: string;
  issuerCorrespondentBank3: string;
  issuerCorrespondentBank4: string;
  issuerCorrespondentBank5: string;
  issuerCorrespondentCountry1: string;
  issuerCorrespondentCountry2: string;
  issuerCorrespondentCountry3: string;
  issuerCorrespondentCountry4: string;
  issuerCorrespondentCountry5: string;
  issuerCorrespondentSwift1: string;
  issuerCorrespondentSwift2: string;
  issuerCorrespondentSwift3: string;
  issuerCorrespondentSwift4: string;
  issuerCorrespondentSwift5: string;
  issuerPaymentInstructions: string;

  clientCompany?: mongoose.Types.ObjectId;
  clientName: string;
  clientEmail: string;
  clientCompanyName: string;
  clientAddress: string;
  clientCity: string;
  clientState: string;
  clientCountry: string;
  clientZipCode: string;
  clientPhone: string;
  clientTaxId: string;

  items: IInvoiceItem[];
  amount: number;
  currency: string;
  notes: string;
  description: string;
  dueDate: Date;
  isPaid: boolean;
  paidAt?: Date | null;
  paymentMethod?: string | null;

  invoiceNumber: number;
  invoiceNumberStr: string;
  source: InvoiceSource;

  reminderEnabled: boolean;
  reminderIntervalDays: number;
  reminderHour?: number | null;
  reminderMinute?: number | null;
  lastReminderAt?: Date | null;

  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const invoiceItemSchema = new Schema<IInvoiceItem>(
  {
    description: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number, required: true, min: 0 },
    code: { type: String, trim: true, default: '' }
  },
  { _id: false }
);

const InvoiceSchema = new Schema<IInvoice>(
  {
    issuerName: { type: String, required: true },
    issuerCompany: { type: String, default: '' },
    issuerAddress: { type: String, default: '' },
    issuerCity: { type: String, default: '' },
    issuerState: { type: String, default: '' },
    issuerCountry: { type: String, default: '' },
    issuerZipCode: { type: String, default: '' },
    issuerPhone: { type: String, default: '' },
    issuerEmail: { type: String, default: '' },
    issuerLogoUrl: { type: String, default: '' },
    issuerSignatureUrl: { type: String, default: '' },
    issuerSwiftCode: { type: String, default: '' },
    issuerIban: { type: String, default: '' },
    issuerCardNumber: { type: String, default: '' },
    issuerBankName: { type: String, default: '' },
    issuerCorrespondentBank1: { type: String, default: '' },
    issuerCorrespondentBank2: { type: String, default: '' },
    issuerCorrespondentBank3: { type: String, default: '' },
    issuerCorrespondentBank4: { type: String, default: '' },
    issuerCorrespondentBank5: { type: String, default: '' },
    issuerCorrespondentCountry1: { type: String, default: '' },
    issuerCorrespondentCountry2: { type: String, default: '' },
    issuerCorrespondentCountry3: { type: String, default: '' },
    issuerCorrespondentCountry4: { type: String, default: '' },
    issuerCorrespondentCountry5: { type: String, default: '' },
    issuerCorrespondentSwift1: { type: String, default: '' },
    issuerCorrespondentSwift2: { type: String, default: '' },
    issuerCorrespondentSwift3: { type: String, default: '' },
    issuerCorrespondentSwift4: { type: String, default: '' },
    issuerCorrespondentSwift5: { type: String, default: '' },
    issuerPaymentInstructions: { type: String, default: '' },

    clientCompany: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    clientName: { type: String, required: true },
    clientEmail: { type: String, required: true },
    clientCompanyName: { type: String, default: '' },
    clientAddress: { type: String, default: '' },
    clientCity: { type: String, default: '' },
    clientState: { type: String, default: '' },
    clientCountry: { type: String, default: '' },
    clientZipCode: { type: String, default: '' },
    clientPhone: { type: String, default: '' },
    clientTaxId: { type: String, default: '' },

    items: { type: [invoiceItemSchema], default: [] },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'USD' },
    notes: { type: String, default: '' },
    description: { type: String, default: '' },
    dueDate: { type: Date, required: true },
    isPaid: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    paymentMethod: { type: String, default: null },

    invoiceNumber: { type: Number, index: true, unique: true, sparse: true },
    invoiceNumberStr: { type: String, index: true, unique: true, sparse: true },
    source: { type: String, enum: ['MANUAL', 'HOURS'], default: 'MANUAL' },

    reminderEnabled: { type: Boolean, default: false },
    reminderIntervalDays: { type: Number, default: 7 },
    reminderHour: { type: Number, default: null },
    reminderMinute: { type: Number, default: null },
    lastReminderAt: { type: Date, default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

InvoiceSchema.index({ clientCompany: 1, createdAt: -1 });
InvoiceSchema.index({ clientEmail: 1, createdAt: -1 });
InvoiceSchema.index({ isPaid: 1, reminderEnabled: 1 });

export default mongoose.model<IInvoice>('Invoice', InvoiceSchema);
