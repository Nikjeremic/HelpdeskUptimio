const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000;

export const getLockRemainingMs = (user: any): number => {
  if (!user?.lockUntil) {
    return 0;
  }

  return Math.max(0, new Date(user.lockUntil).getTime() - Date.now());
};

export const isAccountLocked = (user: any): boolean => {
  return getLockRemainingMs(user) > 0;
};

export const clearExpiredLock = (user: any): void => {
  if (user.lockUntil && new Date(user.lockUntil).getTime() <= Date.now()) {
    user.loginAttempts = 0;
    user.lockUntil = undefined;
  }
};

export const registerFailedLogin = async (user: any): Promise<boolean> => {
  const attempts = (user.loginAttempts || 0) + 1;
  user.loginAttempts = attempts;

  let lockedNow = false;
  if (attempts >= MAX_LOGIN_ATTEMPTS) {
    user.lockUntil = new Date(Date.now() + LOCK_TIME_MS);
    lockedNow = true;
  }

  await user.save();
  return lockedNow;
};

export const clearLoginAttempts = (user: any): void => {
  user.loginAttempts = 0;
  user.lockUntil = undefined;
};

export const getLockMessage = (user: any): string => {
  const remainingMs = getLockRemainingMs(user);
  const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
  return `Account is temporarily locked due to too many failed login attempts. Try again in ${minutes} min.`;
};
