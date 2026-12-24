import { requireSupabase } from '@/lib/supabase';
import { withRequestTimeout } from '@/lib/request-timeout';

export type UserDataExport = Record<string, unknown>;

// Returns the caller's own data as a structured JSON document. The RPC is
// scoped server-side to auth.uid(); there is no way to export another user.
export async function exportUserData(): Promise<UserDataExport> {
  const { data, error } = await withRequestTimeout(
    requireSupabase().rpc('export_own_data'),
    20_000,
    'Data export timed out. Please try again.',
  );
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') {
    throw new Error('The export could not be generated. Please try again.');
  }
  return data as UserDataExport;
}

// Permanently deletes the caller's account and all associated data.
// Server-side cascade removes profile, preferences, meals, coach history,
// recognition records and telemetry; auth sessions are revoked with the
// auth.users row. There is no undo.
export async function deleteOwnAccount(): Promise<void> {
  const { error } = await withRequestTimeout(
    requireSupabase().rpc('delete_own_account'),
    20_000,
    'Account deletion timed out. Please try again.',
  );
  if (error) throw new Error(error.message);
}
