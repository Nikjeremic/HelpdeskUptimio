export const USERNAME_REGEX = /^[a-z0-9._-]{3,30}$/;

export const normalizeUsername = (value: unknown): string => {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
};

export const getUsernameValidationError = (username: string): string | null => {
  if (!username) {
    return 'Username is required';
  }

  if (!USERNAME_REGEX.test(username)) {
    return 'Username must be 3-30 characters and can contain only letters, numbers, dots, hyphens, or underscores';
  }

  return null;
};
