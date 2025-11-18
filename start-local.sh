#!/bin/bash
# 🚀 Brzo pokretanje lokalnog development okruženja

echo "🚀 Pokretanje Helpdesk Uptimio - Lokalno"
echo "========================================"
echo ""

# 1. Pokreni Backend
echo "📦 Pokrećem Backend na portu 3002..."
cd /home/nikjeremic/Desktop/HelpdeskUptimio/backend

# Proveri da li je vec pokrenut
if pgrep -f "node.*server.js" > /dev/null; then
    echo "⚠️  Backend je već pokrenut!"
    echo "   PID: $(pgrep -f 'node.*server.js')"
else
    nohup node dist/server.js > /tmp/backend-dev.log 2>&1 &
    BACKEND_PID=$!
    echo "✅ Backend pokrenut! PID: $BACKEND_PID"
fi

sleep 2

# Proveri backend status
if curl -s http://localhost:3002/api/ > /dev/null 2>&1; then
    echo "✅ Backend odgovara na http://localhost:3002/api"
else
    echo "❌ Backend NE odgovara! Proveri /tmp/backend-dev.log"
    tail -20 /tmp/backend-dev.log
    exit 1
fi

echo ""
echo "📱 Sada pokreni Frontend u NOVOM TERMINALU:"
echo ""
echo "   cd /home/nikjeremic/Desktop/HelpdeskUptimio/frontend"
echo "   npm start"
echo ""
echo "✅ Posle toga otvori: http://localhost:3000"
echo ""
echo "📋 Backend log: tail -f /tmp/backend-dev.log"
echo ""


