create extension if not exists pg_trgm with schema extensions;

create function public.normalize_food_search_text(p_value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(
    btrim(
      regexp_replace(
        normalize(lower(coalesce(p_value, '')), NFC),
        '[[:space:][:punct:]।॥]+',
        ' ',
        'g'
      )
    ),
    ''
  );
$$;

create table public.food_catalog_sources (
  source_id text primary key,
  name text not null,
  edition text not null,
  source_url text not null,
  license text not null,
  license_url text not null,
  attribution text not null,
  notes text not null
);

create table public.food_catalog_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  category text not null check (category in ('grain', 'legume', 'dairy', 'vegetable', 'snack', 'prepared_dish', 'meat', 'other')),
  preparation_state text not null check (preparation_state in ('raw', 'cooked', 'prepared', 'fried', 'baked')),
  dietary_classification text not null check (dietary_classification in ('vegetarian', 'vegan', 'eggetarian', 'non_vegetarian', 'unknown')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.food_catalog_translations (
  food_id uuid not null references public.food_catalog_items (id) on delete cascade,
  language_code text not null check (language_code in ('en', 'hi', 'mr')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  normalized_name text generated always as (public.normalize_food_search_text(name)) stored,
  primary key (food_id, language_code),
  check (normalized_name is not null)
);

create table public.food_catalog_aliases (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.food_catalog_items (id) on delete cascade,
  language_code text not null check (language_code in ('en', 'hi', 'mr')),
  alias text not null check (char_length(btrim(alias)) between 1 and 120),
  normalized_alias text generated always as (public.normalize_food_search_text(alias)) stored,
  check (normalized_alias is not null),
  unique (food_id, language_code, normalized_alias)
);

create table public.food_catalog_nutrition (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.food_catalog_items (id) on delete cascade,
  source_id text not null references public.food_catalog_sources (source_id),
  source_reference text not null,
  data_status text not null check (data_status in ('survey_reference', 'estimated', 'incomplete')),
  source_context text not null,
  energy_kcal_per_100g numeric(10, 4) check (energy_kcal_per_100g is null or energy_kcal_per_100g >= 0),
  protein_g_per_100g numeric(10, 4) check (protein_g_per_100g is null or protein_g_per_100g >= 0),
  carbohydrates_g_per_100g numeric(10, 4) check (carbohydrates_g_per_100g is null or carbohydrates_g_per_100g >= 0),
  fat_g_per_100g numeric(10, 4) check (fat_g_per_100g is null or fat_g_per_100g >= 0),
  fiber_g_per_100g numeric(10, 4) check (fiber_g_per_100g is null or fiber_g_per_100g >= 0),
  sugars_g_per_100g numeric(10, 4) check (sugars_g_per_100g is null or sugars_g_per_100g >= 0),
  sodium_mg_per_100g numeric(10, 4) check (sodium_mg_per_100g is null or sodium_mg_per_100g >= 0),
  created_at timestamptz not null default now(),
  unique (food_id, source_id, source_reference)
);

create table public.food_catalog_servings (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.food_catalog_items (id) on delete cascade,
  source_id text not null references public.food_catalog_sources (source_id),
  source_reference text not null,
  name_en text not null,
  name_hi text not null,
  name_mr text not null,
  grams numeric(10, 4) not null check (grams > 0),
  created_at timestamptz not null default now(),
  unique (food_id, source_id, source_reference, name_en)
);

create index food_catalog_items_active_category_idx
  on public.food_catalog_items (category, dietary_classification, slug)
  where is_active;

create index food_catalog_translations_name_trgm_idx
  on public.food_catalog_translations using gin (normalized_name extensions.gin_trgm_ops);

create index food_catalog_aliases_name_trgm_idx
  on public.food_catalog_aliases using gin (normalized_alias extensions.gin_trgm_ops);

alter table public.food_catalog_sources enable row level security;
alter table public.food_catalog_items enable row level security;
alter table public.food_catalog_translations enable row level security;
alter table public.food_catalog_aliases enable row level security;
alter table public.food_catalog_nutrition enable row level security;
alter table public.food_catalog_servings enable row level security;

revoke all on public.food_catalog_sources from anon, authenticated;
revoke all on public.food_catalog_items from anon, authenticated;
revoke all on public.food_catalog_translations from anon, authenticated;
revoke all on public.food_catalog_aliases from anon, authenticated;
revoke all on public.food_catalog_nutrition from anon, authenticated;
revoke all on public.food_catalog_servings from anon, authenticated;

grant select on public.food_catalog_sources to anon, authenticated;
grant select on public.food_catalog_items to anon, authenticated;
grant select on public.food_catalog_translations to anon, authenticated;
grant select on public.food_catalog_aliases to anon, authenticated;
grant select on public.food_catalog_nutrition to anon, authenticated;
grant select on public.food_catalog_servings to anon, authenticated;

create policy "Public can read food catalogue sources"
  on public.food_catalog_sources for select
  to anon, authenticated
  using (true);

create policy "Public can read active food catalogue items"
  on public.food_catalog_items for select
  to anon, authenticated
  using (is_active);

create policy "Public can read active food catalogue translations"
  on public.food_catalog_translations for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.food_catalog_items
      where food_catalog_items.id = food_catalog_translations.food_id
        and food_catalog_items.is_active
    )
  );

create policy "Public can read active food catalogue aliases"
  on public.food_catalog_aliases for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.food_catalog_items
      where food_catalog_items.id = food_catalog_aliases.food_id
        and food_catalog_items.is_active
    )
  );

create policy "Public can read active food catalogue nutrition"
  on public.food_catalog_nutrition for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.food_catalog_items
      where food_catalog_items.id = food_catalog_nutrition.food_id
        and food_catalog_items.is_active
    )
  );

create policy "Public can read active food catalogue servings"
  on public.food_catalog_servings for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.food_catalog_items
      where food_catalog_items.id = food_catalog_servings.food_id
        and food_catalog_items.is_active
    )
  );

create function public.search_food_catalog(
  p_query text,
  p_language text default 'en',
  p_category text default null,
  p_dietary_classification text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  slug text,
  category text,
  preparation_state text,
  dietary_classification text,
  display_name text,
  name_en text,
  name_hi text,
  name_mr text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  normalized_query text;
begin
  if p_language is null or p_language not in ('en', 'hi', 'mr') then
    raise exception 'Unsupported food catalogue language'
      using errcode = '22023';
  end if;

  if p_category is not null and p_category not in (
    'grain', 'legume', 'dairy', 'vegetable', 'snack', 'prepared_dish', 'meat', 'other'
  ) then
    raise exception 'Unsupported food catalogue category'
      using errcode = '22023';
  end if;

  if p_dietary_classification is not null and p_dietary_classification not in (
    'vegetarian', 'vegan', 'eggetarian', 'non_vegetarian', 'unknown'
  ) then
    raise exception 'Unsupported dietary classification'
      using errcode = '22023';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 50 or p_offset is null or p_offset < 0 then
    raise exception 'Food catalogue pagination is out of range'
      using errcode = '22023';
  end if;

  normalized_query := public.normalize_food_search_text(p_query);
  if normalized_query is null then
    return;
  end if;
  if char_length(normalized_query) > 80 then
    raise exception 'Food catalogue search query is too long'
      using errcode = '22023';
  end if;

  return query
    with matches as (
      select
        translation.food_id,
        translation.language_code,
        case
          when translation.normalized_name = normalized_query then 0
          when translation.normalized_name like normalized_query || '%' then 1
          else 2
        end as match_priority
      from public.food_catalog_translations as translation
      where translation.normalized_name = normalized_query
        or translation.normalized_name like normalized_query || '%'
        or (
          char_length(normalized_query) >= 3
          and translation.normalized_name like '%' || normalized_query || '%'
        )

      union all

      select
        alias.food_id,
        alias.language_code,
        case
          when alias.normalized_alias = normalized_query then 0
          when alias.normalized_alias like normalized_query || '%' then 1
          else 2
        end as match_priority
      from public.food_catalog_aliases as alias
      where alias.normalized_alias = normalized_query
        or alias.normalized_alias like normalized_query || '%'
        or (
          char_length(normalized_query) >= 3
          and alias.normalized_alias like '%' || normalized_query || '%'
        )
    ),
    ranked as (
      select
        matches.food_id,
        min(matches.match_priority * 2 + case when matches.language_code = p_language then 0 else 1 end) as match_rank
      from matches
      group by matches.food_id
    ),
    localized_names as (
      select
        translation.food_id,
        max(translation.name) filter (where translation.language_code = 'en') as name_en,
        max(translation.name) filter (where translation.language_code = 'hi') as name_hi,
        max(translation.name) filter (where translation.language_code = 'mr') as name_mr
      from public.food_catalog_translations as translation
      group by translation.food_id
    )
    select
      item.id,
      item.slug,
      item.category,
      item.preparation_state,
      item.dietary_classification,
      coalesce(
        case p_language
          when 'en' then localized_names.name_en
          when 'hi' then localized_names.name_hi
          when 'mr' then localized_names.name_mr
        end,
        localized_names.name_en,
        localized_names.name_hi,
        localized_names.name_mr
      ) as display_name,
      localized_names.name_en,
      localized_names.name_hi,
      localized_names.name_mr
    from ranked
    join public.food_catalog_items as item on item.id = ranked.food_id
    join localized_names on localized_names.food_id = item.id
    where item.is_active
      and (p_category is null or item.category = p_category)
      and (p_dietary_classification is null or item.dietary_classification = p_dietary_classification)
    order by ranked.match_rank, item.slug
    limit p_limit
    offset p_offset;
end;
$$;

revoke all on function public.normalize_food_search_text(text) from public;
grant execute on function public.normalize_food_search_text(text) to anon, authenticated;
revoke all on function public.search_food_catalog(text, text, text, text, integer, integer) from public;
grant execute on function public.search_food_catalog(text, text, text, text, integer, integer) to anon, authenticated;
