import crypto from 'crypto';

const RECOVERY_CODE_COUNT = 8;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomChar = (): string => {
  const bytes = crypto.randomBytes(1);
  return CODE_ALPHABET[bytes[0] % CODE_ALPHABET.length];
};

export const normalizeRecoveryCode = (value: string): string => {
  return String(value || '').replace(/[-\s]/g, '').toUpperCase();
};

export const hashRecoveryCode = (value: string): string => {
  return crypto.createHash('sha256').update(normalizeRecoveryCode(value)).digest('hex');
};

export const formatRecoveryCode = (raw: string): string => {
  const normalized = normalizeRecoveryCode(raw);
  return `${normalized.slice(0, 4)}-${normalized.slice(4, 8)}`;
};

export const generateRecoveryCodes = (): string[] => {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = Array.from({ length: 8 }, randomChar).join('');
    return formatRecoveryCode(raw);
  });
};

export const hashRecoveryCodes = (codes: string[]): string[] => {
  return codes.map(hashRecoveryCode);
};
