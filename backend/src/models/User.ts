import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { UserRole, UserStatus } from '../types';

export interface IUser extends Document {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role: UserRole;
  company: mongoose.Types.ObjectId;
  status: UserStatus;
  timezone: string;
  language: string;
  phone?: string;
  avatar?: string;
  allowedCompanies?: mongoose.Types.ObjectId[];
  canViewAllCompanies?: boolean;
  lastLogin?: Date;
  loginAttempts?: number;
  lockUntil?: Date;
  resetPasswordToken?: string;
  resetPasswordExpire?: Date;
  refreshToken?: string;
  refreshTokenExpire?: Date;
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
    language: {
      type: String,
      default: 'sr'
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

// Note: unique index is already defined via the field option above
UserSchema.index({ company: 1, role: 1 });

export default mongoose.model<IUser>('User', UserSchema); 