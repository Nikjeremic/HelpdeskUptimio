#!/bin/bash
# Deploy samo backend-a na server

echo "📦 Kreiranje tar fajla..."
cd /home/nikjeremic/Desktop/HelpdeskUptimio
tar -czf /tmp/backend-deploy.tar.gz -C backend dist package.json

echo "✅ Backend spreman za upload: /tmp/backend-deploy.tar.gz"
echo ""
echo "🚀 Sada uradi na serveru:"
echo "  1. Upload fajl: scp /tmp/backend-deploy.tar.gz user@helpdesk.uptimio.com:/tmp/"
echo "  2. SSH na server: ssh user@helpdesk.uptimio.com"
echo "  3. cd /var/www/helpdesk/backend"
echo "  4. tar -xzf /tmp/backend-deploy.tar.gz"
echo "  5. pm2 restart helpdesk-backend"
echo "  6. pm2 logs helpdesk-backend"
