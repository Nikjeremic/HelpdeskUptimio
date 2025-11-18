#!/bin/bash
# 🛑 Zaustavljanje lokalnog development okruženja

echo "🛑 Zaustavljam Backend..."

# Zaustavi backend
if pgrep -f "node.*server.js" > /dev/null; then
    pkill -f "node.*server.js"
    echo "✅ Backend zaustavljen!"
else
    echo "ℹ️  Backend nije bio pokrenut"
fi

echo ""
echo "📱 Frontend zaustavite sa Ctrl+C u terminalu gde radi"
echo ""


