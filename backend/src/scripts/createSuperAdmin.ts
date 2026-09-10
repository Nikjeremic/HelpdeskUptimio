import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from '../models/User';
import Company from '../models/Company';
import { UserRole } from '../types';

// Učitaj environment varijable
dotenv.config();

async function createSuperAdmin(): Promise<void> {
  try {
    // Poveži sa bazom
    await mongoose.connect(process.env.MONGODB_URI || '');
    console.log('✅ Connected to database');

    // Proveri da li već postoji super admin
    const existingAdmin = await User.findOne({ role: UserRole.SUPER_ADMIN });
    if (existingAdmin) {
      console.log('⚠️ Super admin already exists:', existingAdmin.email);
      return;
    }

    // Kreiraj ili pronađi Uptimio kompaniju
    let uptimioCompany = await Company.findOne({ name: 'Uptimio' });
    if (!uptimioCompany) {
      uptimioCompany = new Company({
        name: 'Uptimio',
        type: 'SERVICE_PROVIDER',
        isOwner: true,
        modules: { projects: true },
        email: 'info@uptimio.com',
        phone: '+381 11 123 4567',
        address: {
          street: 'Bulevar Kralja Aleksandra',
          city: 'Beograd',
          state: 'Srbija',
          zipCode: '11000',
          country: 'Srbija'
        },
        status: 'ACTIVE'
      });
      await uptimioCompany.save();
      console.log('✅ Created Uptimio company');
    }

    const { provisionCompanyUploads } = await import('../utils/companyUploads');
    await provisionCompanyUploads(uptimioCompany);

    // Lozinka se hešuje u User pre-save hooku — ne hešuj ovde
    const superAdmin = new User({
      firstName: 'Nikola',
      lastName: 'Jeremic',
      email: 'nikjeremic@uptimio.com',
      password: 'H@do33sokatsui',
      role: UserRole.SUPER_ADMIN,
      company: uptimioCompany._id,
      status: 'ACTIVE',
      phone: '+381 64 123 4567',
      timezone: 'Europe/Belgrade',
      language: 'sr',
      canViewAllCompanies: true,
      allowedCompanies: []
    });

    await superAdmin.save();
    console.log('✅ Created super admin user:', superAdmin.email);

    // Kreiraj i test korisnika
    const testUser = new User({
      firstName: 'Test',
      lastName: 'User',
      email: 'test@uptimio.com',
      password: 'Test123!',
      role: UserRole.END_USER,
      company: uptimioCompany._id,
      status: 'ACTIVE',
      phone: '+381 64 987 6543',
      timezone: 'Europe/Belgrade',
      language: 'sr',
      canViewAllCompanies: false,
      allowedCompanies: []
    });

    await testUser.save();
    console.log('✅ Created test user:', testUser.email);

    console.log('\n🎉 Initial users created:');
    console.log('Super Admin: nikjeremic@uptimio.com / H@do33sokatsui');
    console.log('Test User: test@uptimio.com / Test123!');

  } catch (error) {
    console.error('❌ Error:', error);
  } finally {
    await mongoose.disconnect();
    console.log('📡 Disconnected from database');
  }
}

// Pokreni script
createSuperAdmin();
