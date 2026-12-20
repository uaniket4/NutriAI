-- Allow 'quota_unavailable' as a coach usage event status so fail-closed
-- quota denials are observable in telemetry.
alter table public.coach_usage_events
  drop constraint coach_usage_events_status_check;

alter table public.coach_usage_events
  add constraint coach_usage_events_status_check check (status in (
    'completed',
    'provider_timeout',
    'provider_error',
    'persist_failed',
    'rate_limited',
    'duplicate_processing',
    'replay',
    'quota_unavailable'
  ));
