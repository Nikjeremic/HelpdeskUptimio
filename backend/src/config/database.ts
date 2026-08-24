import mongoose from 'mongoose';

const RETRY_MS = 15000;

const getServerErrors = (error: any): string[] => {
  const servers = error?.reason?.servers;
  if (!servers || typeof servers.forEach !== 'function') {
    return [];
  }

  const details: string[] = [];
  servers.forEach((description: any, host: string) => {
    const cause = description?.error?.message || description?.reason || 'nema detalja';
    details.push(`${host}: ${cause}`);
  });
  return details;
};

export const connectDB = async (): Promise<void> => {
  const mongoURI = process.env.MONGODB_URI || '';

  if (!mongoURI) {
    console.error('❌ MONGODB_URI is not set');
    return;
  }

  try {
    await mongoose.connect(mongoURI, {
      family: 4,
      serverSelectionTimeoutMS: 10000
    });
    console.log('✅ MongoDB connected successfully');

    const { syncCompanyUploadFolders } = await import('../utils/companyUploads');
    const { migrateNotificationLanguage } = await import('../utils/notificationLocale');
    await syncCompanyUploadFolders();
    await migrateNotificationLanguage();
  } catch (error: any) {
    const details = getServerErrors(error);
    const message = error.message || 'unknown error';
    console.error('❌ MongoDB connection error:', message);
    if (details.length) {
      console.error('❌ Atlas/host detalji:\n' + details.join('\n'));
    }

    const isAuthError = /auth/i.test(message);
    if (isAuthError) {
      console.error('⚠️ MongoDB authentication failed. Check MONGODB_URI user/password in cPanel env. Will not retry a bad password.');
      return;
    }

    console.error(`⚠️ Server stays up. Next MongoDB retry in ${RETRY_MS / 1000}s.`);
    setTimeout(() => {
      connectDB().catch(() => undefined);
    }, RETRY_MS);
  }
};

mongoose.connection.on('disconnected', () => {
  console.log('⚠️ MongoDB disconnected');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB error:', err.message);
});
