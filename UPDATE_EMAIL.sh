#!/bin/bash
# Update Email Password for support@uptimio.com

echo "📧 Email Configuration Update"
echo "=============================="
echo ""
echo "Email postavke su updateovane:"
echo "  Host: mail.uptimio.com"
echo "  Port: 465 (SSL/TLS)"
echo "  User: support@uptimio.com"
echo ""
echo "⚠️  VAŽNO: Treba da uneseš lozinku za support@uptimio.com"
echo ""
read -p "Unesi lozinku za support@uptimio.com: " -s EMAIL_PASSWORD
echo ""

# Update .env fajl
cd /home/nikjeremic/Desktop/HelpdeskUptimio/backend
cp .env .env.backup-$(date +%Y%m%d-%H%M%S)

# Remove old EMAIL_ lines and add new ones
grep -v "^EMAIL_" .env > .env.new

cat >> .env.new << EOF
# Email Configuration
EMAIL_HOST=mail.uptimio.com
EMAIL_PORT=465
EMAIL_USER=support@uptimio.com
EMAIL_PASS=$EMAIL_PASSWORD
EMAIL_FROM=support@uptimio.com
EMAIL_FROM_NAME=Uptimio Helpdesk
EOF

mv .env.new .env

echo ""
echo "✅ .env fajl updateovan!"
echo ""
echo "🔍 Testiram email konekciju..."
echo ""

# Test email
node -e "
const nodemailer = require('nodemailer');
require('dotenv').config();

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT),
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  },
  tls: {
    rejectUnauthorized: false
  }
});

transporter.verify((error, success) => {
  if (error) {
    console.log('❌ Email greška:', error.message);
    console.log('');
    console.log('Proveri lozinku i pokušaj ponovo.');
    process.exit(1);
  } else {
    console.log('✅ Email server je spreman!');
    console.log('');
    console.log('📧 Mejlovi će biti poslati sa: support@uptimio.com');
    console.log('');
    console.log('🚀 Sada restart-uj backend:');
    console.log('   cd /home/nikjeremic/Desktop/HelpdeskUptimio/backend');
    console.log('   pm2 restart helpdesk-backend');
    console.log('   (ili: pkill -f node.*server.js && node dist/server.js &)');
    process.exit(0);
  }
});
"

