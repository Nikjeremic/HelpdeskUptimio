#!/bin/bash

echo "🚀 Pokretanje Helpdesk Uptimio Backend..."
echo ""

cd backend

# Proveri da li postoje node_modules
if [ ! -d "node_modules" ]; then
    echo "📦 Instaliram zavisnosti..."
    npm install
fi

echo "✅ Pokrećem backend server..."
npm run dev 