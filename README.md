# Helpdesk Uptimio 🎫

Moderna help desk aplikacija za upravljanje ticket-ima, korisnicima i podrškom klijenata sa **lepim zelenim sidebar-om** i **modernim UI dizajnom**.

## ✨ Nova Verzija - Unapređeni UI

### 🎨 Dizajn Promene:
- ✅ **Prelepi zeleni sidebar** sa gradijentima
- ✅ **Moderan i optimizovan layout**
- ✅ **Animacije i hover efekti**
- ✅ **Responzivni dizajn** (mobilni i desktop)
- ✅ **Kolabirajući sidebar** za više prostora
- ✅ **Unapređeni Dashboard** sa statistikama i grafikonima
- ✅ **Zelena tema** kroz celu aplikaciju
- ✅ **Inter font** za moderniji izgled
- ✅ **Smooth animacije i tranzicije**

## Tehnologije

### Backend
- Node.js
- Express.js
- MongoDB
- TypeScript
- Socket.io (real-time chat)

### Frontend
- React.js
- TypeScript
- PrimeReact
- React Router
- Axios

## Struktura projekta

```
HelpdeskUptimio/
├── backend/          # Node.js/Express API server
│   ├── src/
│   │   ├── models/   # MongoDB modeli
│   │   ├── routes/   # API endpoints
│   │   ├── controllers/
│   │   ├── middleware/
│   │   └── config/
│   └── package.json
├── frontend/         # React aplikacija
│   ├── src/
│   │   ├── components/  # Novi moderan Layout sa zelenim sidebar-om
│   │   ├── pages/       # Unapređen Dashboard i ostale stranice
│   │   ├── services/
│   │   └── types/
│   └── package.json
└── README.md
```

## Pokretanje

### Backend
```bash
cd backend
npm install
npm run dev
```

Backend će biti dostupan na: **http://localhost:5000**

### Frontend
```bash
cd frontend
npm install
npm start
```

Frontend će biti dostupan na: **http://localhost:3000**

## 🎯 Nove Funkcionalnosti UI-ja

### Zeleni Sidebar
- Gradijent od #10b981 do #059669
- Ikonica za svaku stavku menija
- Hover efekti i animacije
- Toggle dugme za collapse/expand
- User profil na dnu sidebar-a
- Logout dugme

### Dashboard
- 4 statistike kartice (Ukupno, Novi, U Toku, Rešeni)
- Grafikon sa raspodelom tiketa
- Tabela najnovijih tiketa
- Brze akcije dugmad
- Trend indikatori
- Progress bar-ovi

### Auth Stranice
- Animirani zeleni gradijent pozadina
- Smooth slide-up animacije
- Hover efekti na dugmadima
- Ripple efekat na button click
- Responsive dizajn

## Funkcionalnosti

- 🎫 Upravljanje ticket-ima
- 👥 Upravljanje korisnicima i rolama
- 🏢 Multi-tenant (više kompanija)
- ⏱️ Praćenje vremena rada
- 💬 Real-time chat
- 📊 SLA pravila i eskalacije
- 🔐 Autentifikacija i autorizacija
- 🌍 Multi-jezik podrška
- 🎨 **Moderan zeleni UI dizajn**
- ✨ **Animacije i tranzicije**
- 📱 **Responzivni dizajn**

## 🖥️ Pristupne Tačke

| Servis | URL | Opis |
|--------|-----|------|
| Frontend | http://localhost:3000 | React aplikacija sa novim UI-jem |
| Backend API | http://localhost:5000 | Express API |
| Login | http://localhost:3000/login | Prijavljivanje |
| Register | http://localhost:3000/register | Registracija |
| Dashboard | http://localhost:3000/dashboard | Dashboard sa statistikama |
| Tiketi | http://localhost:3000/tickets | Lista tiketa |

## 🚀 Brzi Start

1. **Pokrenite Backend:**
   ```bash
   ./start-backend.sh
   ```

2. **Pokrenite Frontend (novi terminal):**
   ```bash
   ./start-frontend.sh
   ```

3. **Registrujte se:**
   - Email: test@example.com
   - Password: test123

4. **Uživajte u novom modernom UI-ju!** 🎉

## 🎨 UI Komponente

### Sidebar Features:
- Logo sa animacijom
- Navigacioni meni sa ikonama
- Active state indikator
- Hover efekti sa translateX
- Collapse/Expand funkcionalnost
- User avatar i info
- Logout dugme

### Top Bar:
- Breadcrumb navigacija
- Notification dugme
- Settings dugme
- Hover efekti

### Cards:
- Moderne zaobljene kartice
- Box shadow efekti
- Hover animacije (translateY)
- Gradient borders

## 🎨 Boje Teme

| Element | Boja | Hex |
|---------|------|-----|
| Sidebar Primary | Zelena | #10b981 |
| Sidebar Dark | Tamno zelena | #059669 |
| Background | Siva | #f0f4f8 |
| Accent | Plava | #3b82f6 |
| Success | Zelena | #10b981 |
| Warning | Narandžasta | #f59e0b |
| Danger | Crvena | #ef4444 |

## 📱 Responzivnost

- **Desktop (>1024px):** Pun sidebar + glavni sadržaj
- **Tablet (768-1024px):** Kolapsirani sidebar
- **Mobile (<768px):** Hidden sidebar sa toggle opcijom

## 🔧 Optimizacije

- Smooth scroll
- CSS transitions na svim elementima
- Optimizovani font (Inter)
- Custom scrollbar
- Lazy loading
- Optimizovane animacije
- Reduced motion podrška

## 📖 Dokumentacija

Za detaljnije informacije, pogledajte:
- **QUICK_START.md** - Brzi start vodič
- **UPUTSTVO.md** - Detaljna uputstva na srpskom

## 🆘 Pomoć

Ako imate problema:
1. Proverite da li su oba servera pokrenuta
2. Očistite cache browsera
3. Reinstalirajte node_modules
4. Proverite portove 3000 i 5000

---

**Verzija:** 2.0.0 - Modern Green UI  
**Datum:** Oktobar 2025  
**Dizajn:** Moderan zeleni sidebar sa optimizovanim UX/UI 