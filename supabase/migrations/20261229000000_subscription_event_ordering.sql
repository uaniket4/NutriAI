-- RevenueCat webhook ordering: record the timestamp of the last applied
-- event so out-of-order or duplicate deliveries cannot regress subscription
-- state (e.g. a delayed EXPIRATION overwriting a newer RENEWAL).

alter table public.subscriptions
  add column last_event_at timestamptz;
