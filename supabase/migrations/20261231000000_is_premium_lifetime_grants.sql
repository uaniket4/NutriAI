-- is_premium() must accept active non-expiring grants. RevenueCat
-- promotional/lifetime entitlements have expires_date = null, and the
-- sync-entitlement/webhook writers store that as expires_at = null — the
-- previous "expires_at is not null" check silently kept those users on Free.
-- Revoked rows are still excluded by the status filter ('expired',
-- 'inactive'), so a null expiry only grants premium while status is a
-- granting one.
create or replace function public.is_premium(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return false;
  end if;
  -- Authenticated callers may only resolve their own entitlement; the
  -- service role (auth.uid() is null) may resolve any user.
  if (select auth.uid()) is not null and (select auth.uid()) <> p_user_id then
    return false;
  end if;
  return exists (
    select 1
    from public.subscriptions as s
    where s.user_id = p_user_id
      and (s.expires_at is null or s.expires_at > pg_catalog.now())
      and s.status in ('active', 'cancelled', 'billing_issue')
  );
end;
$$;

revoke all on function public.is_premium(uuid) from public, anon;
grant execute on function public.is_premium(uuid) to authenticated, service_role;
