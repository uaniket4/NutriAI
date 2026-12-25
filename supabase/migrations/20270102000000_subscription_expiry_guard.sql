-- A granting subscription status must always carry an access-end timestamp.
-- Lifetime / promotional grants are stored as 'infinity' — a real timestamptz
-- value, not null — so no webhook, sync or future writer can produce an
-- unbounded free premium by forgetting expires_at. is_premium() already
-- treats 'infinity' > now() as premium; its null branch remains only as
-- defence for any legacy rows.
alter table public.subscriptions
  add constraint subscriptions_granting_requires_expiry
  check (
    status not in ('active', 'cancelled', 'billing_issue')
    or expires_at is not null
  );
