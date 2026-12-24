import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migrationSource = readFileSync(
  new URL('../supabase/migrations/20261226000000_user_data_rights.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const serviceSource = readFileSync(
  new URL('../src/features/account/account-service.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const screenSource = readFileSync(
  new URL('../src/features/profile/ProfileScreen.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const subscriptionExportSource = readFileSync(
  new URL('../supabase/migrations/20261228000000_export_subscriptions.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

describe('delete_own_account migration', () => {
  it('scopes deletion to the authenticated caller with no user-supplied id', () => {
    const fnStart = migrationSource.indexOf('create function public.delete_own_account');
    const fnEnd = migrationSource.indexOf('revoke all on function public.delete_own_account');
    const body = migrationSource.slice(fnStart, fnEnd);
    expect(body).toContain('auth.uid()');
    expect(body).toContain('delete from auth.users where id = v_user_id');
    expect(body).not.toMatch(/p_user_id|p_target/);
    expect(body).toContain("errcode = '42501'");
  });

  it('is security definer but only executable by authenticated users', () => {
    expect(migrationSource).toContain('security definer');
    expect(migrationSource).toContain(
      'revoke all on function public.delete_own_account() from public, anon',
    );
    expect(migrationSource).toContain(
      'grant execute on function public.delete_own_account() to authenticated',
    );
    expect(migrationSource).not.toMatch(
      /grant execute on function public\.delete_own_account\(\) to (anon|service_role)/,
    );
  });

  it('relies on verified cascade coverage of every user table', () => {
    // All user-owned tables reference auth.users ON DELETE CASCADE (verified
    // across migrations 20261129-20261225); the function deletes only the
    // auth.users row so the cascade is the single deletion mechanism.
    expect(migrationSource).not.toMatch(/delete from public\./);
    expect(migrationSource.match(/delete from auth\.users/g)?.length).toBe(1);
  });
});

describe('export_own_data migration', () => {
  it('is scoped to auth.uid() and returns structured jsonb', () => {
    const fnStart = migrationSource.indexOf('create function public.export_own_data');
    const fnEnd = migrationSource.indexOf('revoke all on function public.export_own_data');
    const body = migrationSource.slice(fnStart, fnEnd);
    expect(body).toContain('auth.uid()');
    expect(body).toContain('returns jsonb');
    expect(body).not.toMatch(/p_user_id|p_target/);
  });

  it('exports user content but excludes operational telemetry', () => {
    for (const table of [
      'public.profiles',
      'public.user_preferences',
      'public.meal_logs',
      'public.meal_log_items',
      'public.coach_conversations',
      'public.coach_messages',
      'public.food_recognition_requests',
    ]) {
      expect(migrationSource).toContain(table);
    }
    // Usage telemetry is operational monitoring data, not user content.
    expect(migrationSource).not.toContain('coach_usage_events');
    expect(migrationSource).not.toContain('food_recognition_usage_events');
    expect(migrationSource).not.toContain('coach_usage_counters');
    const fnStart = migrationSource.indexOf('create function public.export_own_data');
    const fnEnd = migrationSource.indexOf('revoke all on function public.export_own_data');
    expect(migrationSource.slice(fnStart, fnEnd)).not.toContain('auth.users');
  });

  it('is executable only by authenticated users', () => {
    expect(migrationSource).toContain(
      'revoke all on function public.export_own_data() from public, anon',
    );
    expect(migrationSource).toContain(
      'grant execute on function public.export_own_data() to authenticated',
    );
  });
});

describe('account-service client', () => {
  it('calls only the two scoped RPCs with timeouts', () => {
    expect(serviceSource).toContain("rpc('export_own_data')");
    expect(serviceSource).toContain("rpc('delete_own_account')");
    expect(serviceSource.match(/withRequestTimeout\(/g)?.length).toBe(2);
    expect(serviceSource).not.toContain('service_role');
    expect(serviceSource).not.toContain('SUPABASE_SERVICE');
  });
});

describe('profile screen wiring', () => {
  it('requires explicit confirmation before deletion', () => {
    expect(screenSource).toContain('Alert.alert');
    const alertIdx = screenSource.indexOf('Alert.alert');
    const deleteIdx = screenSource.indexOf('confirmDeleteAccount');
    // The destructive path only runs inside the Alert onPress callback.
    expect(screenSource.indexOf('onPress: () => void confirmDeleteAccount()')).toBeGreaterThan(alertIdx);
    expect(deleteIdx).toBeGreaterThan(-1);
  });

  it('clears the local session after server-side deletion', () => {
    expect(screenSource).toContain('deleteOwnAccount()');
    expect(screenSource).toContain('signOut()');
    expect(screenSource).toContain("router.replace('/login')");
  });

  it('exports via the system share sheet without storing files', () => {
    expect(screenSource).toContain('Share.share');
    expect(screenSource).toContain('exportUserData()');
    expect(screenSource).not.toContain('FileSystem');
    expect(screenSource).not.toContain('writeAsStringAsync');
  });
});

describe('subscription data in export', () => {
  it('includes the user-owned subscriptions row in export_own_data', () => {
    expect(subscriptionExportSource).toContain('create or replace function public.export_own_data');
    expect(subscriptionExportSource).toContain("'subscription'");
    expect(subscriptionExportSource).toContain('public.subscriptions');
    expect(subscriptionExportSource).toContain('s.user_id = v_user_id');
    expect(subscriptionExportSource).not.toMatch(/delete from public\./);
  });
});

describe('revenuecat-webhook privacy and ordering', () => {
  const webhookSource = readFileSync(
    new URL('../supabase/functions/revenuecat-webhook/index.ts', import.meta.url),
    'utf8',
  ).replace(/\r\n/g, '\n');

  it('requires the shared webhook secret before processing', () => {
    expect(webhookSource).toContain('REVENUECAT_WEBHOOK_SECRET');
    expect(webhookSource).toContain('secretsMatch');
    expect(webhookSource.indexOf('Unauthorized')).toBeLessThan(webhookSource.indexOf('await req.json()'));
  });

  it('validates app_user_id as a UUID and skips anonymous ids', () => {
    expect(webhookSource).toContain('uuidPattern');
    expect(webhookSource).toContain('anonymous, skipped');
  });

  it('ignores unknown event types so they cannot mutate entitlements', () => {
    expect(webhookSource).toContain('KNOWN_EVENTS');
    expect(webhookSource).toContain('unhandled event type');
  });

  it('rejects events without a usable timestamp', () => {
    expect(webhookSource).toContain('event_timestamp_ms');
    expect(webhookSource).toContain('Missing event timestamp');
  });

  it('skips stale or duplicate deliveries via last_event_at', () => {
    expect(webhookSource).toContain('last_event_at');
    expect(webhookSource).toContain('stale or duplicate event');
  });

  it('never logs webhook payloads or secrets', () => {
    expect(webhookSource).not.toMatch(/console\.(log|error|warn|info)\([^)]*payload/);
    expect(webhookSource).not.toMatch(/console\.(log|error|warn|info)\([^)]*secret/i);
    expect(webhookSource).not.toContain('app_user_id,');
  });
});
