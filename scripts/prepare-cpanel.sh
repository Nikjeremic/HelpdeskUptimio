#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "1/3 Frontend production build..."
npm --prefix frontend run build

echo "2/3 Backend TypeScript build..."
npm --prefix backend run build

echo "3/3 Kopiram frontend u backend/public..."
rm -rf backend/public
mkdir -p backend/public backend/uploads
cp -r frontend/build/. backend/public/

echo
echo "Spremano za cPanel upload iz foldera backend/:"
echo "  dist/"
echo "  public/"
echo "  package.json"
echo "  package-lock.json"
echo "  uploads/"
echo
echo "Ne uploaduj: src/, node_modules/, .env, .htaccess"
echo "Na serveru: npm ci --omit=dev && Restart Node app"
