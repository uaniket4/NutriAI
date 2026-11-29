export type AuthFormErrorCode = 'nameLength' | 'invalidEmail' | 'passwordRequired' | 'passwordLength';
export type AuthFormErrors = Partial<Record<'displayName' | 'email' | 'password', AuthFormErrorCode>>;

export function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function validateLogin(email: string, password: string): AuthFormErrors {
  const errors: AuthFormErrors = {};
  if (!validateEmail(email)) errors.email = 'invalidEmail';
  if (!password) errors.password = 'passwordRequired';
  return errors;
}

export function validateRegistration(displayName: string, email: string, password: string): AuthFormErrors {
  const errors = validateLogin(email, password);
  const nameLength = displayName.trim().length;
  if (nameLength < 2 || nameLength > 80) errors.displayName = 'nameLength';
  if (password.length < 8) errors.password = 'passwordLength';
  return errors;
}
