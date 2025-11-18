import express, { Application } from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import hpp from 'hpp';
import { Server } from 'socket.io';
import http from 'http';
import { connectDB } from './config/database';
import { apiLimiter, speedLimiter } from './middleware/rateLimiter';

// Učitaj environment varijable
dotenv.config();

// Importuj rute
import authRoutes from './routes/auth';
import ticketRoutes from './routes/tickets';
import companyRoutes from './routes/companies';
import userRoutes from './routes/users';
import notificationRoutes from './routes/notifications';
import timeTrackingRoutes from './routes/timeTracking';

// Kreiraj Express aplikaciju
const app: Application = express();
const server = http.createServer(app);

// Socket.IO setup
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Security Middleware
app.use(helmet());
app.use(cors({ 
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true 
}));

// Rate Limiting & Speed Limiting
app.use('/api/', apiLimiter);
app.use('/api/', speedLimiter);

// Body Parser
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data Sanitization protiv NoSQL injection
app.use(mongoSanitize());

// Prevent HTTP Parameter Pollution
app.use(hpp());

// Logging
app.use(morgan('dev'));

// Poveži sa bazom
connectDB();

// Rute
app.get('/', (req, res) => {
  res.json({ message: 'Helpdesk Uptimio API - Server je aktivan ✅' });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK',
    message: 'Helpdesk Uptimio API - Server je aktivan ✅',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development'
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/companies', companyRoutes);
app.use('/api/users', userRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/time-tracking', timeTrackingRoutes);

// Socket.IO za real-time chat i notifikacije
io.on('connection', (socket) => {
  console.log('✅ Korisnik povezan:', socket.id);

  // Autentifikacija korisnika
  socket.on('authenticate', (userId) => {
    if (userId) {
      socket.join(`user-${userId}`);
      console.log(`✅ Korisnik ${userId} autentifikovan`);
    }
  });

  // Join ticket room za chat
  socket.on('join-ticket', (ticketId) => {
    socket.join(`ticket-${ticketId}`);
    console.log(`Korisnik ${socket.id} se pridružio tiketu ${ticketId}`);
  });

  // Send chat message
  socket.on('send-message', async (data) => {
    const { ticketId, message } = data;
    
    // Emituj celu poruku (koja već ima populisan sender) svim korisnicima u sobi
    io.to(`ticket-${ticketId}`).emit('new-message', message);
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log('❌ Korisnik diskonektovan:', socket.id);
  });
});

// Pokreni server
const PORT = process.env.PORT || 3002;

server.listen(PORT, () => {
  console.log(`🚀 Server pokrenut na portu ${PORT} u ${process.env.NODE_ENV} modu`);
});

export { io }; 