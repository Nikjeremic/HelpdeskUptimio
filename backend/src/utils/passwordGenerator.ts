/**
 * Generator jakih lozinki za nove korisnike
 */

// Karakter setovi za generisanje lozinki
const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const NUMBERS = '0123456789';
const SYMBOLS = '!@#$%^&*()_+-=[]{}|;:,.<>?';

/**
 * Generiše jaku lozinku sa sledećim karakteristikama:
 * - Minimum 12 karaktera (preporučeno 16)
 * - Sadrži velika slova, mala slova, brojeve i simbole
 * - Minimalno 2 karaktera iz svake kategorije
 */
export const generateStrongPassword = (length: number = 16): string => {
  if (length < 12) {
    throw new Error('Lozinka mora imati minimum 12 karaktera');
  }

  let password = '';
  const allChars = LOWERCASE + UPPERCASE + NUMBERS + SYMBOLS;

  // Obavezno dodaj minimum 2 karaktera iz svake kategorije
  password += getRandomChars(LOWERCASE, 2);
  password += getRandomChars(UPPERCASE, 2);
  password += getRandomChars(NUMBERS, 2);
  password += getRandomChars(SYMBOLS, 2);

  // Popuni ostatak random karakterima
  const remainingLength = length - password.length;
  password += getRandomChars(allChars, remainingLength);

  // Promešaj karaktere da ne budu u predvidivom redosledu
  return shuffleString(password);
};

/**
 * Uzima random karaktere iz datog seta
 */
const getRandomChars = (charset: string, count: number): string => {
  let result = '';
  for (let i = 0; i < count; i++) {
    result += charset[Math.floor(Math.random() * charset.length)];
  }
  return result;
};

/**
 * Meša karaktere u stringu (Fisher-Yates shuffle)
 */
const shuffleString = (str: string): string => {
  const arr = str.split('');
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join('');
};

/**
 * Validira jačinu lozinke
 */
export const validatePasswordStrength = (password: string): {
  isStrong: boolean;
  score: number;
  feedback: string[];
} => {
  const feedback: string[] = [];
  let score = 0;

  // Proveri dužinu
  if (password.length < 8) {
    feedback.push('Password must be at least 8 characters');
  } else if (password.length < 12) {
    feedback.push('At least 12 characters is recommended');
    score += 1;
  } else if (password.length >= 16) {
    score += 3;
  } else {
    score += 2;
  }

  // Proveri mala slova
  if (/[a-z]/.test(password)) {
    score += 1;
  } else {
    feedback.push('Add lowercase letters');
  }

  // Proveri velika slova
  if (/[A-Z]/.test(password)) {
    score += 1;
  } else {
    feedback.push('Add uppercase letters');
  }

  // Proveri brojeve
  if (/[0-9]/.test(password)) {
    score += 1;
  } else {
    feedback.push('Add numbers');
  }

  // Proveri simbole
  if (/[^a-zA-Z0-9]/.test(password)) {
    score += 2;
  } else {
    feedback.push('Add special characters (!@#$%^&*)');
  }

  // Proveri za česte/lake lozinke
  const commonPasswords = ['password', '123456', 'qwerty', 'admin', 'letmein'];
  if (commonPasswords.some(common => password.toLowerCase().includes(common))) {
    feedback.push('Password contains common/weak phrases');
    score -= 2;
  }

  const isStrong = score >= 6 && feedback.length === 0;

  return {
    isStrong,
    score: Math.max(0, Math.min(10, score)),
    feedback
  };
};

/**
 * Generiše privremenu lozinku za email (kraću ali opet jaku)
 */
export const generateTemporaryPassword = (): string => {
  return generateStrongPassword(12);
};

