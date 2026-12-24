export type AuthFormErrorCode = 'nameLength' | 'invalidEmail' | 'passwordRequired' | 'passwordLength' | 'passwordMismatch';
export type AuthFormErrors = Partial<Record<'displayName' | 'email' | 'password' | 'confirmPassword', AuthFormErrorCode>>;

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

export function validatePasswordReset(password: string, confirmPassword: string): AuthFormErrors {
  const errors: AuthFormErrors = {};
  if (password.length < 8) errors.password = 'passwordLength';
  if (password !== confirmPassword) errors.confirmPassword = 'passwordMismatch';
  return errors;
}

export function validatePhoneNumber(phone: string) {
  return /^\+[1-9]\d{7,14}$/.test(phone.trim());
}

export function validatePhoneOtp(code: string) {
  return /^\d{6}$/.test(code.trim());
}

export type AuthCallback =
  | { type: 'tokens'; accessToken: string; refreshToken: string }
  | { type: 'code'; code: string };

export function parseAuthCallback(url: string, expectedRedirectTo: string): AuthCallback {
  let callbackUrl: URL;
  let redirectUrl: URL;
  try {
    callbackUrl = new URL(url);
    redirectUrl = new URL(expectedRedirectTo);
  } catch {
    throw new Error('The authentication redirect URL is invalid.');
  }
  if (
    callbackUrl.protocol !== redirectUrl.protocol ||
    callbackUrl.hostname !== redirectUrl.hostname ||
    callbackUrl.port !== redirectUrl.port ||
    callbackUrl.pathname !== redirectUrl.pathname
  ) {
    throw new Error('The authentication redirect did not match the app callback.');
  }

  const hashParams = new URLSearchParams(callbackUrl.hash.replace(/^#/, ''));
  const queryParams = callbackUrl.searchParams;
  const getParameter = (name: string) => hashParams.get(name) ?? queryParams.get(name);
  const errorDescription = getParameter('error_description') ?? getParameter('error');
  if (errorDescription) throw new Error(errorDescription);

  const code = getParameter('code');
  if (code) return { type: 'code', code };

  const accessToken = getParameter('access_token');
  const refreshToken = getParameter('refresh_token');
  if (accessToken && refreshToken) {
    return { type: 'tokens', accessToken, refreshToken };
  }
  throw new Error('The authentication provider did not return a valid session.');
}
