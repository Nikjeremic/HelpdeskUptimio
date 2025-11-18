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
        default: 'sr'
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
    }
  },
  {
    timestamps: true
  }
);

CompanySchema.index({ name: 1, type: 1 });
CompanySchema.index({ parentCompany: 1 });

export default mongoose.model<ICompany>('Company', CompanySchema); 