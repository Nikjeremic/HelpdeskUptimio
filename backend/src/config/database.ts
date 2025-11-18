import mongoose from 'mongoose';

export const connectDB = async (): Promise<void> => {
  try {
    const mongoURI = process.env.MONGODB_URI || '';
    
    await mongoose.connect(mongoURI);
    
    console.log('✅ MongoDB povezan uspešno');
  } catch (error) {
    console.error('❌ MongoDB greška pri povezivanju:', error);
    process.exit(1);
  }
};

mongoose.connection.on('disconnected', () => {
  console.log('⚠️ MongoDB diskonektovan');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB greška:', err);
}); 