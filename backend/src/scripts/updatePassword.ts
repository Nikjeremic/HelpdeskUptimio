import dotenv from 'dotenv';
import { connectDB } from '../config/database';
import User from '../models/User';

dotenv.config();

function parseArgs(): { email: string; password: string } {
  const args = process.argv.slice(2);
  const map: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (key && value && key.startsWith('--')) {
      map[key.replace(/^--/, '')] = value;
    }
  }
  const email = map.email || process.env.EMAIL || '';
  const password = map.password || process.env.PASSWORD || '';
  return { email, password };
}

async function main(): Promise<void> {
  const { email, password } = parseArgs();
  if (!email || !password) {
    console.error('Usage: ts-node src/scripts/updatePassword.ts --email <email> --password <newPassword>');
    process.exit(1);
  }

  await connectDB();

  const user = await User.findOne({ email });
  if (!user) {
    console.error(`User not found for email: ${email}`);
    process.exit(1);
  }

  user.password = password; // pre-save hook will hash
  await user.save();

  console.log(`Password updated successfully for ${email}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Error updating password:', err);
  process.exit(1);
});


