import dotenv from 'dotenv';
import { connectDB } from '../config/database';
import User from '../models/User';
import { UserRole } from '../types';

dotenv.config();

function parseArgs(): { email: string; role: UserRole } {
  const args = process.argv.slice(2);
  const map: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (key && value && key.startsWith('--')) {
      map[key.replace(/^--/, '')] = value;
    }
  }
  const email = map.email || '';
  const role = (map.role as UserRole) || UserRole.SUPER_ADMIN;
  return { email, role };
}

async function main(): Promise<void> {
  const { email, role } = parseArgs();
  if (!email) {
    console.error('Usage: ts-node src/scripts/updateRole.ts --email <email> --role <SUPER_ADMIN|ADMIN|AGENT|END_USER|CLIENT_ADMIN|BILLING|VIEWER>');
    process.exit(1);
  }

  await connectDB();

  const user = await User.findOne({ email });
  if (!user) {
    console.error(`User not found for email: ${email}`);
    process.exit(1);
  }

  user.role = role;
  await user.save();

  console.log(`Role updated successfully for ${email} -> ${role}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Error updating role:', err);
  process.exit(1);
});


