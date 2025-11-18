import rateLimit from 'express-rate-limit';
import slowDown from 'express-slow-down';

/**
 * Rate Limiter za login endpoint
 * Max 10 pokušaja u 15 minuta
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuta
  max: 10, // Max 10 pokušaja (povećano sa 5)
  message: {
    message: 'Too many login attempts. Please try again in 15 minutes.',
    retryAfter: 15 * 60
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Broji pokušaje po IP adresi
  keyGenerator: (req) => {
    return req.ip || req.socket.remoteAddress || 'unknown';
  },
  // Skip successful logins
  skipSuccessfulRequests: true
});

/**
 * General API Rate Limiter
 * Max 500 zahteva po minuti
 */
export const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minut
  max: 500, // Max 500 zahteva (povećano sa 100)
  message: {
    message: 'Too many API requests. Please try again in 1 minute.',
    retryAfter: 60
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
});

/**
 * Strict Rate Limiter za osetljive operacije
 * Max 10 pokušaja u 1 satu
 */
export const strictLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 sat
  max: 10, // Max 10 pokušaja (povećano sa 3)
  message: {
    message: 'Too many attempts. Please try again in 1 hour.',
    retryAfter: 60 * 60
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
});

/**
 * Speed Limiter - usporava odgovore nakon 200 zahteva
 * Alternativa za Rate Limiter - omogućava zahteve ali ih usporava
 */
export const speedLimiter: any = slowDown({
  windowMs: 15 * 60 * 1000, // 15 minuta
  delayAfter: 200, // Nakon 200 zahteva počni da usporavaj (povećano sa 50)
  delayMs: (hits) => hits * 50, // Dodaj 50ms po zahtevu (smanjeno sa 100ms)
  maxDelayMs: 3000 // Max delay 3 sekunde (smanjeno sa 5s)
});

/**
 * Password Reset Rate Limiter
 * Max 5 pokušaja u 1 satu
 */
export const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 sat
  max: 5, // Max 5 pokušaja (povećano sa 3)
  message: {
    message: 'Too many password reset requests. Please try again in 1 hour.',
    retryAfter: 60 * 60
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
});

/**
 * Registration Rate Limiter
 * Max 5 registracija po IP u 1 satu
 */
export const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 sat
  max: 5, // Max 5 registracija (povećano sa 3)
  message: {
    message: 'Too many registration attempts. Please try again in 1 hour.',
    retryAfter: 60 * 60
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
});

