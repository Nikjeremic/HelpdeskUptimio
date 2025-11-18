#!/bin/bash

echo "🎨 Pokretanje Helpdesk Uptimio Frontend..."
echo ""

cd frontend

# Proveri da li postoje node_modules
if [ ! -d "node_modules" ]; then
    echo "📦 Instaliram zavisnosti..."
    npm install
fi

echo "✅ Pokrećem React aplikaciju..."
npm start 