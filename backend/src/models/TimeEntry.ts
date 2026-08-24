import mongoose, { Schema, Document } from 'mongoose';

export interface ITimeEntry extends Document {
  ticket: mongoose.Types.ObjectId;
  agent: mongoose.Types.ObjectId;
  startTime: Date;
  endTime?: Date;
  actualSeconds: number; // Realno vreme
  durationSeconds: number; // Billable vreme (zaokruženo na 30 min)
  billable: boolean;
  invoice?: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const TimeEntrySchema: Schema = new Schema(
  {
    ticket: {
      type: Schema.Types.ObjectId,
      ref: 'Ticket',
      required: true
    },
    agent: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    startTime: {
      type: Date,
      required: true
    },
    endTime: {
      type: Date
    },
    actualSeconds: {
      type: Number,
      default: 0
    },
    durationSeconds: {
      type: Number,
      default: 0
    },
    billable: {
      type: Boolean,
      default: true
    },
    invoice: {
      type: Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null
    },
    note: {
      type: String,
      trim: true
    }
  },
  {
    timestamps: true
  }
);

// Automatski izračunaj trajanje kada se postavi endTime
TimeEntrySchema.pre<ITimeEntry>('save', function (next) {
  if (this.endTime && this.startTime) {
    const endTime = this.endTime as Date;
    const startTime = this.startTime as Date;
    const actualSeconds = Math.floor((endTime.getTime() - startTime.getTime()) / 1000);
    
    // Čuvaj actual vreme
    this.actualSeconds = actualSeconds;
    
    // Zaokruži na 30 minuta (1800 sekundi)
    // Ako je manje od 30 min, uzmi 30 min
    // Ako je više, zaokruži na sledećih 30 min
    const billableSeconds = Math.ceil(actualSeconds / 1800) * 1800;
    this.durationSeconds = billableSeconds;
  }
  next();
});

TimeEntrySchema.index({ ticket: 1, agent: 1 });
TimeEntrySchema.index({ agent: 1, startTime: -1 });
TimeEntrySchema.index({ invoice: 1 });

export default mongoose.model<ITimeEntry>('TimeEntry', TimeEntrySchema); 