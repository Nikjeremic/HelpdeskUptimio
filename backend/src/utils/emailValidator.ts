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
    errors.push('Email address is required');
    return { isValid: false, errors, warnings };
  }

  // Trim i lowercase
  email = email.trim().toLowerCase();

  // Proveri format
  if (!EMAIL_REGEX.test(email)) {
    errors.push('Invalid email address format');
    return { isValid: false, errors, warnings };
  }

  // Proveri dužinu
  if (email.length > 254) {
    errors.push('Email address is too long (max 254 characters)');
  }

  // Proveri local part (pre @)
  const [localPart, domain] = email.split('@');
  
  if (localPart.length > 64) {
    errors.push('Email local part is too long (max 64 characters)');
  }

  if (localPart.startsWith('.') || localPart.endsWith('.')) {
    errors.push('Email cannot start or end with a dot');
  }

  if (localPart.includes('..')) {
    errors.push('Email cannot contain consecutive dots');
  }

  // Proveri domen
  if (!domain || domain.length === 0) {
    errors.push('Email must have a domain');
    return { isValid: false, errors, warnings };
  }

  if (!domain.includes('.')) {
    errors.push('Domain must have a TLD (e.g. .com, .rs)');
  }

  // Proveri za privremene email adrese
  if (DISPOSABLE_EMAIL_DOMAINS.some(disposable => domain.includes(disposable))) {
    warnings.push('⚠️ Disposable email address - not recommended');
  }

  // Proveri za poznate poslovne provajdere
  if (BUSINESS_EMAIL_PROVIDERS.includes(domain)) {
    warnings.push('💡 Personal email provider - consider using a business email');
  }

  // Proveri za popularno zloupotrebljene karaktere
  if (email.includes('+')) {
    warnings.push('💡 Email contains a "+" alias - it may be used for multiple accounts');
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

