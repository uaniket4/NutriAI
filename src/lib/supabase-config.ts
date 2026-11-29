export function isSupabaseUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname !== 'your-project-ref.supabase.co' &&
      Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function isPublishableSupabaseKey(value: string | undefined): value is string {
  if (!value || /\s/.test(value) || value.startsWith('sb_secret_')) return false;
  if (value.startsWith('sb_publishable_')) return true;

  const encodedPayload = value.split('.')[1];
  if (!encodedPayload || typeof globalThis.atob !== 'function') return false;
  try {
    const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(globalThis.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { role?: unknown };
    return payload.role === 'anon';
  } catch {
    return false;
  }
}
