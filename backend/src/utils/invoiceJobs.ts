import cron from 'node-cron';
import Invoice from '../models/Invoice';
import {
  sendDailyOverdueReminderEmail,
  sendInvoiceReminderEmail
} from './invoiceEmail';

export const startInvoiceJobs = (): void => {
  cron.schedule('*/5 * * * *', async () => {
    try {
      const now = new Date();
      const invoices = await Invoice.find({ isPaid: false, reminderEnabled: true });

      for (const invoice of invoices) {
        const hasDailyTime =
          typeof invoice.reminderHour === 'number' && typeof invoice.reminderMinute === 'number';

        let shouldSend = false;
        if (hasDailyTime && (invoice.reminderIntervalDays || 1) === 1) {
          const target = new Date(now);
          target.setHours(invoice.reminderHour as number, invoice.reminderMinute as number, 0, 0);
          const startOfToday = new Date(now);
          startOfToday.setHours(0, 0, 0, 0);
          const last = invoice.lastReminderAt ? new Date(invoice.lastReminderAt) : null;
          const sentToday = last && last >= startOfToday;
          shouldSend = !sentToday && now.getTime() >= target.getTime();
        } else {
          const last = invoice.lastReminderAt ? new Date(invoice.lastReminderAt) : null;
          const intervalMs = (invoice.reminderIntervalDays || 7) * 24 * 60 * 60 * 1000;
          shouldSend = !last || now.getTime() - last.getTime() >= intervalMs;
        }

        if (shouldSend) {
          await sendInvoiceReminderEmail(
            invoice.clientEmail,
            String(invoice._id),
            invoice.clientName
          );
          invoice.lastReminderAt = now;
          await invoice.save();
        }
      }
    } catch (error) {
      console.error('Invoice reminder scheduler error:', error);
    }
  });

  cron.schedule('0 9 * * *', async () => {
    try {
      const fifteenDaysAgo = new Date();
      fifteenDaysAgo.setDate(fifteenDaysAgo.getDate() - 15);

      const unpaid = await Invoice.find({
        isPaid: false,
        createdAt: { $gte: fifteenDaysAgo }
      });

      const byEmail = new Map<string, typeof unpaid>();
      for (const invoice of unpaid) {
        const list = byEmail.get(invoice.clientEmail) || [];
        list.push(invoice);
        byEmail.set(invoice.clientEmail, list);
      }

      for (const [email, invoices] of byEmail.entries()) {
        if (invoices.length < 2) continue;
        const totalAmount = invoices.reduce((sum, invoice) => sum + invoice.amount, 0);
        const oldest = invoices.reduce((current, invoice) =>
          invoice.createdAt < current.createdAt ? invoice : current
        );
        await sendDailyOverdueReminderEmail(
          email,
          invoices[0].clientName,
          invoices.length,
          totalAmount,
          oldest.createdAt
        );
      }
    } catch (error) {
      console.error('Daily overdue invoice reminder error:', error);
    }
  });

  console.log('✅ Invoice reminder jobs scheduled');
};
