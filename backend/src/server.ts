import express, { Application } from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import hpp from 'hpp';
import fs from 'fs';
import path from 'path';
import { Server } from 'socket.io';
import http from 'http';
import mongoose from 'mongoose';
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
import auditRoutes from './routes/audit';
import invoiceRoutes from './routes/invoices';
import projectRoutes from './routes/projects';
import dealRoutes from './routes/deals';
import { initEmailQueue } from './utils/emailQueue';
import { startInvoiceJobs } from './utils/invoiceJobs';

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

app.set('trust proxy', 1);

// Security Middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false
}));
app.use(cors({ 
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true 
}));

// Rate Limiting & Speed Limiting
app.use('/api/', apiLimiter);
app.use('/api/', speedLimiter);

// Body Parser
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Data Sanitization protiv NoSQL injection
app.use(mongoSanitize());

// Prevent HTTP Parameter Pollution
app.use(hpp());

// Logging
app.use(morgan('dev'));

const uploadsDir = process.env.UPLOADS_ROOT
  ? path.resolve(process.env.UPLOADS_ROOT)
  : path.join(__dirname, '../uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

// Poveži sa bazom
connectDB();

// Health check endpoint
app.get('/api/health', (req, res) => {
  const mongoReady = mongoose.connection.readyState === 1;
  res.status(mongoReady ? 200 : 503).json({
    status: mongoReady ? 'OK' : 'DEGRADED',
    mongo: mongoReady ? 'connected' : 'disconnected',
    message: 'Helpdesk Uptimio API - Server is running ✅',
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
app.use('/api/audit-logs', auditRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/deals', dealRoutes);

function isSpaRequest(reqPath: string): boolean {
  return !reqPath.startsWith('/api') &&
    !reqPath.startsWith('/socket.io') &&
    !reqPath.startsWith('/uploads');
}

function serveFrontend(): boolean {
  const frontendPath = process.env.FRONTEND_BUILD_PATH
    ? path.resolve(process.env.FRONTEND_BUILD_PATH)
    : path.join(__dirname, '../public');
  const indexFile = path.join(frontendPath, 'index.html');

  if (!fs.existsSync(indexFile)) {
    console.warn('⚠️ Frontend build not found:', indexFile);
    return false;
  }

  app.use(express.static(frontendPath));
  app.get('*', (req, res, next) => {
    if (!isSpaRequest(req.path)) {
      return next();
    }
    res.sendFile(indexFile);
  });
  console.log('✅ Frontend served from', frontendPath);
  return true;
}

if (process.env.NODE_ENV === 'production') {
  const served = serveFrontend();
  if (!served) {
    app.get('/', (_req, res) => {
      res.json({ message: 'Helpdesk Uptimio API - Server is running ✅' });
    });
  }
} else {
  app.get('/', (_req, res) => {
    res.json({ message: 'Helpdesk Uptimio API - Server is running ✅' });
  });
}

// Socket.IO za real-time chat i notifikacije
io.on('connection', (socket) => {
  console.log('✅ User connected:', socket.id);

  // Autentifikacija korisnika
  socket.on('authenticate', (userId) => {
    if (userId) {
      socket.join(`user-${userId}`);
      console.log(`✅ User ${userId} authenticated`);
    }
  });

  // Join ticket room za chat
  socket.on('join-ticket', (ticketId) => {
    socket.join(`ticket-${ticketId}`);
    console.log(`User ${socket.id} joined ticket ${ticketId}`);
  });

  // Send chat message
  socket.on('send-message', async (data) => {
    const { ticketId, message } = data;
    
    // Emituj celu poruku (koja već ima populisan sender) svim korisnicima u sobi
    io.to(`ticket-${ticketId}`).emit('new-message', message);
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log('❌ User disconnected:', socket.id);
  });
});

// Pokreni server
const PORT = process.env.PORT || 3002;

server.listen(PORT, () => {
  console.log(`🚀 Server started on port ${PORT} in ${process.env.NODE_ENV} mode`);
  initEmailQueue().catch((error) => {
    console.warn('⚠️ Email queue failed to start:', error.message);
  });
  startInvoiceJobs();
});

export { io }; 