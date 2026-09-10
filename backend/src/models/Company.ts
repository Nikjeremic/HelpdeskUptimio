import mongoose, { Schema, Document } from 'mongoose';

export interface ICompany extends Document {
  name: string;
  type: 'SERVICE_PROVIDER' | 'CLIENT';
  isOwner: boolean;
  parentCompany?: mongoose.Types.ObjectId;
  email: string;
  phone?: string;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    country?: string;
    zipCode?: string;
  };
  settings?: {
    timezone: string;
    defaultLanguage: string;
    businessHours?: {
      start: string;
      end: string;
      days: string[];
    };
  };
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  logo?: string;
  icon?: string;
  branding?: {
    primaryColor?: string;
    sidebarColor?: string;
    sidebarTextColor?: string;
    buttonTextColor?: string;
  };
  modules?: {
    projects?: boolean;
    projectsHidden?: boolean;
    projectsTrialStartedAt?: Date;
    projectsTrialEndsAt?: Date;
    projectsTrialStartedBy?: mongoose.Types.ObjectId;
  };
  billing?: {
    issuer?: string;
    contactName?: string;
    hourlyRate?: number;
    currency?: string;
    taxId?: string;
    swiftCode?: string;
    iban?: string;
    cardNumber?: string;
    bankName?: string;
    correspondentBank1?: string;
    correspondentBank2?: string;
    correspondentBank3?: string;
    correspondentBank4?: string;
    correspondentBank5?: string;
    correspondentCountry1?: string;
    correspondentCountry2?: string;
    correspondentCountry3?: string;
    correspondentCountry4?: string;
    correspondentCountry5?: string;
    correspondentSwift1?: string;
    correspondentSwift2?: string;
    correspondentSwift3?: string;
    correspondentSwift4?: string;
    correspondentSwift5?: string;
    paymentInstructions?: string;
  };
  uploadSlug?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CompanySchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    type: {
      type: String,
      enum: ['SERVICE_PROVIDER', 'CLIENT'],
      required: true
    },
    isOwner: {
      type: Boolean,
      default: false
    },
    parentCompany: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      default: null
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    phone: {
      type: String,
      trim: true
    },
    address: {
      street: String,
      city: String,
      state: String,
      country: String,
      zipCode: String
    },
    settings: {
      timezone: {
        type: String,
        default: 'Europe/Belgrade'
      },
      defaultLanguage: {
        type: String,
        default: 'en'
      },
      businessHours: {
        start: { type: String, default: '09:00' },
        end: { type: String, default: '17:00' },
        days: {
          type: [String],
          default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
        }
      }
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
      default: 'ACTIVE'
    },
    logo: {
      type: String,
      trim: true
    },
    icon: {
      type: String,
      trim: true
    },
    modules: {
      projects: {
        type: Boolean,
        default: false
      },
      projectsHidden: {
        type: Boolean,
        default: false
      },
      projectsTrialStartedAt: {
        type: Date
      },
      projectsTrialEndsAt: {
        type: Date
      },
      projectsTrialStartedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    },
    branding: {
      primaryColor: {
        type: String,
        trim: true
      },
      sidebarColor: {
        type: String,
        trim: true
      },
      sidebarTextColor: {
        type: String,
        trim: true
      },
      buttonTextColor: {
        type: String,
        trim: true
      }
    },
    billing: {
      issuer: { type: String, trim: true, default: '' },
      contactName: { type: String, trim: true, default: '' },
      hourlyRate: { type: Number, min: 0, default: 0 },
      currency: { type: String, trim: true, default: 'USD' },
      taxId: { type: String, trim: true, default: '' },
      swiftCode: { type: String, trim: true, default: '' },
      iban: { type: String, trim: true, default: '' },
      cardNumber: { type: String, trim: true, default: '' },
      bankName: { type: String, trim: true, default: '' },
      correspondentBank1: { type: String, trim: true, default: '' },
      correspondentBank2: { type: String, trim: true, default: '' },
      correspondentBank3: { type: String, trim: true, default: '' },
      correspondentBank4: { type: String, trim: true, default: '' },
      correspondentBank5: { type: String, trim: true, default: '' },
      correspondentCountry1: { type: String, trim: true, default: '' },
      correspondentCountry2: { type: String, trim: true, default: '' },
      correspondentCountry3: { type: String, trim: true, default: '' },
      correspondentCountry4: { type: String, trim: true, default: '' },
      correspondentCountry5: { type: String, trim: true, default: '' },
      correspondentSwift1: { type: String, trim: true, default: '' },
      correspondentSwift2: { type: String, trim: true, default: '' },
      correspondentSwift3: { type: String, trim: true, default: '' },
      correspondentSwift4: { type: String, trim: true, default: '' },
      correspondentSwift5: { type: String, trim: true, default: '' },
      paymentInstructions: { type: String, trim: true, default: '' }
    },
    uploadSlug: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true
    }
  },
  {
    timestamps: true
  }
);

CompanySchema.index({ name: 1, type: 1 });
CompanySchema.index({ parentCompany: 1 });

export default mongoose.model<ICompany>('Company', CompanySchema); 