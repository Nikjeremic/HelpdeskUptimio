/**
 * Validacija i provera email adresa
 */

/**
 * Regex pattern za email validaciju (RFC 5322 standard)
 */
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

/**
 * Lista popularnih privremenih/spam email provajdera
 */
const DISPOSABLE_EMAIL_DOMAINS = [
  'tempmail.com',
  'throwaway.email',
  '10minutemail.com',
  'guerrillamail.com',
  'mailinator.com',
  'trashmail.com',
  'yopmail.com',
  'temp-mail.org',
  'getnada.com'
];

/**
 * Lista popularnih poslovnih email provajdera
 */
const BUSINESS_EMAIL_PROVIDERS = [
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'protonmail.com',
  'icloud.com',
  'aol.com'
];

/**
 * Validira email adresu
 */
export const validateEmail = (email: string): {
  isValid: boolean;
  errors: string[];
  warnings: string[];
} => {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Proveri da li je prazan
  if (!email || email.trim() === '') {
    errors.push('Email adresa je obavezna');
    return { isValid: false, errors, warnings };
  }

  // Trim i lowercase
  email = email.trim().toLowerCase();

  // Proveri format
  if (!EMAIL_REGEX.test(email)) {
    errors.push('Neispravan format email adrese');
    return { isValid: false, errors, warnings };
  }

  // Proveri dužinu
  if (email.length > 254) {
    errors.push('Email adresa je predugačka (max 254 karaktera)');
  }

  // Proveri local part (pre @)
  const [localPart, domain] = email.split('@');
  
  if (localPart.length > 64) {
    errors.push('Lokalni deo email-a je predugačak (max 64 karaktera)');
  }

  if (localPart.startsWith('.') || localPart.endsWith('.')) {
    errors.push('Email ne može početi ili završiti sa tačkom');
  }

  if (localPart.includes('..')) {
    errors.push('Email ne može imati uzastopne tačke');
  }

  // Proveri domen
  if (!domain || domain.length === 0) {
    errors.push('Email mora imati domen');
    return { isValid: false, errors, warnings };
  }

  if (!domain.includes('.')) {
    errors.push('Domen mora imati TLD (npr. .com, .rs)');
  }

  // Proveri za privremene email adrese
  if (DISPOSABLE_EMAIL_DOMAINS.some(disposable => domain.includes(disposable))) {
    warnings.push('⚠️ Privremena email adresa - ne preporučuje se');
  }

  // Proveri za poznate poslovne provajdere
  if (BUSINESS_EMAIL_PROVIDERS.includes(domain)) {
    warnings.push('💡 Lični email provajder - razmotri korišćenje poslovnog email-a');
  }

  // Proveri za popularno zloupotrebljene karaktere
  if (email.includes('+')) {
    warnings.push('💡 Email sadrži "+" alias - može biti korišćen za multiple naloge');
  }

  const isValid = errors.length === 0;

  return { isValid, errors, warnings };
};

/**
 * Sanitizuje email adresu (trim, lowercase)
 */
export const sanitizeEmail = (email: string): string => {
  return email.trim().toLowerCase();
};

/**
 * Proverava da li je email sa određenog domena
 */
export const isFromDomain = (email: string, domain: string): boolean => {
  const [, emailDomain] = sanitizeEmail(email).split('@');
  return emailDomain === domain.toLowerCase();
};

/**
 * Maskira email adresu za prikaz (user***@example.com)
 */
export const maskEmail = (email: string): string => {
  const [localPart, domain] = email.split('@');
  if (localPart.length <= 3) {
    return `${localPart[0]}***@${domain}`;
  }
  return `${localPart.substring(0, 3)}***@${domain}`;
};

/**
 * Ekstraktuje domen iz email adrese
 */
export const extractDomain = (email: string): string => {
  const [, domain] = sanitizeEmail(email).split('@');
  return domain;
};

