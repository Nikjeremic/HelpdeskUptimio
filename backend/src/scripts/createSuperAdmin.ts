import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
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
    console.log('✅ Povezan sa bazom');

    // Proveri da li već postoji super admin
    const existingAdmin = await User.findOne({ role: UserRole.SUPER_ADMIN });
    if (existingAdmin) {
      console.log('⚠️ Super admin već postoji:', existingAdmin.email);
      return;
    }

    // Kreiraj ili pronađi Uptimio kompaniju
    let uptimioCompany = await Company.findOne({ name: 'Uptimio' });
    if (!uptimioCompany) {
      uptimioCompany = new Company({
        name: 'Uptimio',
        type: 'CLIENT',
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
      console.log('✅ Kreirana Uptimio kompanija');
    }

    // Hash lozinku
    const hashedPassword = await bcrypt.hash('H@do33sokatsui', 12);

    // Kreiraj super admin korisnika
    const superAdmin = new User({
      firstName: 'Nikola',
      lastName: 'Jeremic',
      email: 'nikjeremic@uptimio.com',
      password: hashedPassword,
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
    console.log('✅ Kreiran super admin korisnik:', superAdmin.email);

    // Kreiraj i test korisnika
    const testUser = new User({
      firstName: 'Test',
      lastName: 'User',
      email: 'test@uptimio.com',
      password: await bcrypt.hash('Test123!', 12),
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
    console.log('✅ Kreiran test korisnik:', testUser.email);

    console.log('\n🎉 Inicijalni korisnici kreirani:');
    console.log('Super Admin: nikjeremic@uptimio.com / H@do33sokatsui');
    console.log('Test User: test@uptimio.com / Test123!');

  } catch (error) {
    console.error('❌ Greška:', error);
  } finally {
    await mongoose.disconnect();
    console.log('📡 Diskonektovan od baze');
  }
}

// Pokreni script
createSuperAdmin();
