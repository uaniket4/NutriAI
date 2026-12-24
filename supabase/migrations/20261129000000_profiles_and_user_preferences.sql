  create table public.profiles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    display_name text not null default '' check (display_name = '' or char_length(btrim(display_name)) between 2 and 80),
    date_of_birth date check (date_of_birth is null or (date_of_birth >= date '1900-01-01' and date_of_birth <= current_date)),
    sex text check (sex is null or sex in ('female', 'male', 'intersex', 'prefer_not_to_say')),
    height_cm numeric(5, 2) check (height_cm is null or height_cm between 50 and 260),
    current_weight_kg numeric(5, 2) check (current_weight_kg is null or current_weight_kg between 20 and 400),
    goal text check (goal is null or goal in ('lose_weight', 'maintain_weight', 'gain_weight')),
    activity_level text check (activity_level is null or activity_level in ('sedentary', 'light', 'moderate', 'very_active')),
    dietary_preference text check (dietary_preference is null or dietary_preference in ('vegetarian', 'vegan', 'eggetarian', 'non_vegetarian', 'jain', 'other')),
    allergies text[] not null default '{}',
    exclusions text[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint profiles_allergies_limit check (cardinality(allergies) <= 20 and array_position(allergies, null) is null),
    constraint profiles_exclusions_limit check (cardinality(exclusions) <= 20 and array_position(exclusions, null) is null)
  );

  create table public.user_preferences (
    user_id uuid primary key references auth.users (id) on delete cascade,
    language text not null default 'en' check (language in ('en', 'hi', 'mr')),
    theme text not null default 'light' check (theme in ('light', 'dark')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  alter table public.profiles enable row level security;
  alter table public.user_preferences enable row level security;

  revoke all on public.profiles from anon, authenticated;
  revoke all on public.user_preferences from anon, authenticated;
  grant select, insert, update on public.profiles to authenticated;
  grant select, insert, update on public.user_preferences to authenticated;

  create policy "Users can read their own profile"
    on public.profiles for select
    to authenticated
    using ((select auth.uid()) = user_id);

  create policy "Users can create their own profile"
    on public.profiles for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

  create policy "Users can update their own profile"
    on public.profiles for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

  create policy "Users can read their own preferences"
    on public.user_preferences for select
    to authenticated
    using ((select auth.uid()) = user_id);

  create policy "Users can create their own preferences"
    on public.user_preferences for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

  create policy "Users can update their own preferences"
    on public.user_preferences for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

  create function public.set_updated_at()
  returns trigger
  language plpgsql
  set search_path = ''
  as $$
  begin
    new.updated_at = now();
    return new;
  end;
  $$;

  create trigger profiles_set_updated_at
    before update on public.profiles
    for each row execute function public.set_updated_at();

  create trigger user_preferences_set_updated_at
    before update on public.user_preferences
    for each row execute function public.set_updated_at();

  create function public.validate_profile_tags()
  returns trigger
  language plpgsql
  set search_path = ''
  as $$
  declare
    item text;
  begin
    foreach item in array new.allergies || new.exclusions loop
      if item is null or char_length(btrim(item)) not between 1 and 80 then
        raise exception 'Profile food restrictions must contain 1 to 80 non-whitespace characters'
          using errcode = '23514';
      end if;
    end loop;
    return new;
  end;
  $$;

  revoke all on function public.validate_profile_tags() from public, anon, authenticated;

  create trigger profiles_validate_tags
    before insert or update of allergies, exclusions on public.profiles
    for each row execute function public.validate_profile_tags();

  create function public.handle_new_user()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
  as $$
  declare
    preferred_language text;
    preferred_theme text;
  begin
    preferred_language = case
      when new.raw_user_meta_data ->> 'preferred_language' in ('en', 'hi', 'mr')
        then new.raw_user_meta_data ->> 'preferred_language'
      else 'en'
    end;
    preferred_theme = case
      when new.raw_user_meta_data ->> 'theme' in ('light', 'dark')
        then new.raw_user_meta_data ->> 'theme'
      else 'light'
    end;

    insert into public.profiles (user_id, display_name)
    values (
      new.id,
      left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 80)
    )
    on conflict (user_id) do nothing;

    insert into public.user_preferences (user_id, language, theme)
    values (new.id, preferred_language, preferred_theme)
    on conflict (user_id) do nothing;

    return new;
  end;
  $$;

  revoke all on function public.handle_new_user() from public, anon, authenticated;
  revoke all on function public.set_updated_at() from public, anon, authenticated;

  create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();
