-- Store subscriptions (RevenueCat) — server-side mirror of entitlement state.
-- Written only by the revenuecat-webhook Edge Function (service role);
-- users can read their own row.

create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  entitlement text not null default 'premium',
  product_id text,
  store text check (store is null or store in ('APP_STORE', 'PLAY_STORE', 'STRIPE', 'PROMOTIONAL', 'OTHER')),
  status text not null default 'inactive' check (status in ('active', 'inactive', 'expired', 'cancelled', 'billing_issue')),
  expires_at timestamptz,
  revenuecat_app_user_id text,
  last_event_type text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

create policy "Users can read their own subscription"
  on public.subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();
