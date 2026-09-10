import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { UserRole, UserStatus } from '../types';

export interface IUser extends Document {
  firstName: string;
  lastName: string;
  email: string;
  username?: string;
  password: string;
  role: UserRole;
  company: mongoose.Types.ObjectId;
  status: UserStatus;
  timezone: string;
  timezoneAuto?: boolean;
  language: string;
  phone?: string;
  avatar?: string;
  allowedCompanies?: mongoose.Types.ObjectId[];
  canViewAllCompanies?: boolean;
  canViewInvoices?: boolean;
  canViewDeals?: boolean;
  lastLogin?: Date;
  loginAttempts?: number;
  lockUntil?: Date;
  resetPasswordToken?: string;
  resetPasswordExpire?: Date;
  refreshToken?: string;
  refreshTokenExpire?: Date;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorTempSecret?: string;
  twoFactorRecoveryCodes?: string[];
  twoFactorRecoveryCodesRemaining?: number;
  emailVerified?: boolean;
  emailVerificationToken?: string;
  emailVerificationExpire?: Date;
  emailVerificationLastSentAt?: Date;
  emailVerificationHourWindowStart?: Date;
  emailVerificationHourCount?: number;
  notifyEmail?: boolean;
  notifyBrowser?: boolean;
  notifySound?: boolean;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
  getResetPasswordToken(): string;
}

const UserSchema: Schema = new Schema(
  {
    firstName: {
      type: String,
      required: true,
      trim: true
    },
    lastName: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: { unique: true }
    },
    username: {
      type: String,
      lowercase: true,
      trim: true,
      unique: true,
      sparse: true
    },
    password: {
      type: String,
      required: true,
      select: false
    },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.END_USER
    },
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.ACTIVE
    },
    timezone: {
      type: String,
      default: 'Europe/Belgrade'
    },
    timezoneAuto: {
      type: Boolean,
      default: true
    },
    language: {
      type: String,
      default: 'en'
    },
    phone: {
      type: String,
      trim: true
    },
    avatar: {
      type: String
    },
    allowedCompanies: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Company'
      }
    ],
    canViewAllCompanies: {
      type: Boolean,
      default: false
    },
    canViewInvoices: {
      type: Boolean,
      default: false
    },
    canViewDeals: {
      type: Boolean,
      default: false
    },
    lastLogin: {
      type: Date
    },
    loginAttempts: {
      type: Number,
      default: 0
    },
    lockUntil: {
      type: Date
    },
    resetPasswordToken: {
      type: String
    },
    resetPasswordExpire: {
      type: Date
    },
    refreshToken: {
      type: String
    },
    refreshTokenExpire: {
      type: Date
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false
    },
    twoFactorSecret: {
      type: String,
      select: false
    },
    twoFactorTempSecret: {
      type: String,
      select: false
    },
    twoFactorRecoveryCodes: {
      type: [String],
      select: false,
      default: []
    },
    twoFactorRecoveryCodesRemaining: {
      type: Number,
      default: 0
    },
    emailVerified: {
      type: Boolean,
      default: true
    },
    emailVerificationToken: {
      type: String,
      select: false
    },
    emailVerificationExpire: {
      type: Date,
      select: false
    },
    emailVerificationLastSentAt: {
      type: Date
    },
    emailVerificationHourWindowStart: {
      type: Date
    },
    emailVerificationHourCount: {
      type: Number,
      default: 0
    },
    notifyEmail: {
      type: Boolean,
      default: true
    },
    notifyBrowser: {
      type: Boolean,
      default: true
    },
    notifySound: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

// Hash password pre čuvanja
UserSchema.pre<IUser>('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password as string, salt);
  next();
});

// Metoda za proveru passworda
UserSchema.methods.comparePassword = async function (this: IUser, candidatePassword: string): Promise<boolean> {
  return await bcrypt.compare(candidatePassword, this.password as string);
};

UserSchema.index({ company: 1, role: 1 });

export default mongoose.model<IUser>('User', UserSchema); 