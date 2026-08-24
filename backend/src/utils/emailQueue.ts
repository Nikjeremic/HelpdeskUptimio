import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { EmailJobData, sendEmailNow } from './emailTransport';

let emailQueue: Queue<EmailJobData> | null = null;
let redisReady = false;

const sendInProcess = (payload: EmailJobData): void => {
  setImmediate(() => {
    sendEmailNow(payload).catch((error) => {
      console.error('❌ Email fallback error:', error.message);
    });
  });
};

export const initEmailQueue = async (): Promise<void> => {
  const redisUrl = process.env.REDIS_URL?.trim();

  if (!redisUrl) {
    console.log('ℹ️ REDIS_URL is not set. Email is sent asynchronously in-process, without Redis.');
    return;
  }

  let connection: IORedis | null = null;

  try {
    connection = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      connectTimeout: 1500,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null
    });

    connection.on('error', () => {
      // Swallow reconnect noise; fallback path is used when redisReady is false.
    });

    await connection.connect();
    await connection.ping();

    emailQueue = new Queue<EmailJobData>('email', { connection });
    new Worker<EmailJobData>(
      'email',
      async (job) => {
        await sendEmailNow(job.data);
      },
      {
        connection: connection.duplicate(),
        concurrency: 5
      }
    );

    redisReady = true;
    console.log('✅ Email queue (BullMQ/Redis) is active');
  } catch (error: any) {
    redisReady = false;
    emailQueue = null;
    if (connection) {
      connection.disconnect();
    }
    console.warn(`⚠️ Redis is unavailable (${error.message}). Email is sent asynchronously in-process; the UI does not wait for SMTP.`);
  }
};

export const enqueueEmail = async (payload: EmailJobData): Promise<void> => {
  if (emailQueue && redisReady) {
    await emailQueue.add('send', payload, {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000
      },
      removeOnComplete: 100,
      removeOnFail: 200
    });
    return;
  }

  sendInProcess(payload);
};
