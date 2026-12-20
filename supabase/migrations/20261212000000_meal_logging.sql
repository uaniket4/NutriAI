create table public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  log_date date not null,
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  notes text check (notes is null or char_length(btrim(notes)) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, log_date, meal_type)
);

create table public.meal_log_items (
  id uuid primary key default gen_random_uuid(),
  meal_log_id uuid not null references public.meal_logs (id) on delete cascade,
  food_id uuid not null references public.food_catalog_items (id),
  serving_id uuid references public.food_catalog_servings (id) on delete set null,
  food_name_snapshot text not null check (char_length(btrim(food_name_snapshot)) between 1 and 120),
  serving_name_snapshot text check (serving_name_snapshot is null or char_length(btrim(serving_name_snapshot)) between 1 and 120),
  quantity_grams numeric(10, 4) not null check (quantity_grams > 0 and quantity_grams <= 10000),

  energy_kcal_basis_per_100g numeric(10, 4) check (energy_kcal_basis_per_100g is null or energy_kcal_basis_per_100g >= 0),
  protein_g_basis_per_100g numeric(10, 4) check (protein_g_basis_per_100g is null or protein_g_basis_per_100g >= 0),
  carbohydrates_g_basis_per_100g numeric(10, 4) check (carbohydrates_g_basis_per_100g is null or carbohydrates_g_basis_per_100g >= 0),
  fat_g_basis_per_100g numeric(10, 4) check (fat_g_basis_per_100g is null or fat_g_basis_per_100g >= 0),
  fiber_g_basis_per_100g numeric(10, 4) check (fiber_g_basis_per_100g is null or fiber_g_basis_per_100g >= 0),
  sugars_g_basis_per_100g numeric(10, 4) check (sugars_g_basis_per_100g is null or sugars_g_basis_per_100g >= 0),
  sodium_mg_basis_per_100g numeric(10, 4) check (sodium_mg_basis_per_100g is null or sodium_mg_basis_per_100g >= 0),

  calories_snapshot numeric(12, 4) check (calories_snapshot is null or calories_snapshot >= 0),
  protein_snapshot numeric(12, 4) check (protein_snapshot is null or protein_snapshot >= 0),
  carbohydrates_snapshot numeric(12, 4) check (carbohydrates_snapshot is null or carbohydrates_snapshot >= 0),
  fat_snapshot numeric(12, 4) check (fat_snapshot is null or fat_snapshot >= 0),
  fibre_snapshot numeric(12, 4) check (fibre_snapshot is null or fibre_snapshot >= 0),
  sugar_snapshot numeric(12, 4) check (sugar_snapshot is null or sugar_snapshot >= 0),
  sodium_snapshot numeric(12, 4) check (sodium_snapshot is null or sodium_snapshot >= 0),

  source_id text not null references public.food_catalog_sources (source_id),
  source_reference text not null check (char_length(btrim(source_reference)) between 1 and 200),
  data_status text not null check (data_status in ('survey_reference', 'estimated', 'incomplete')),
  source_context text not null check (char_length(btrim(source_context)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.meal_mutation_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key uuid not null,
  operation text not null check (operation in ('add_meal_item', 'update_meal_item', 'delete_meal_item')),
  payload jsonb not null,
  result_payload jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, idempotency_key)
);

create index meal_logs_user_date_idx
  on public.meal_logs (user_id, log_date, meal_type);

create index meal_log_items_meal_log_idx
  on public.meal_log_items (meal_log_id, created_at);

create trigger meal_logs_set_updated_at
  before update on public.meal_logs
  for each row execute function public.set_updated_at();

create trigger meal_log_items_set_updated_at
  before update on public.meal_log_items
  for each row execute function public.set_updated_at();

alter table public.meal_logs enable row level security;
alter table public.meal_log_items enable row level security;
alter table public.meal_mutation_keys enable row level security;

revoke all on public.meal_logs from anon, authenticated;
revoke all on public.meal_log_items from anon, authenticated;
revoke all on public.meal_mutation_keys from anon, authenticated;

grant select on public.meal_logs to authenticated;
grant select on public.meal_log_items to authenticated;

create policy "Users can read their own meal logs"
  on public.meal_logs for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read items for their own meal logs"
  on public.meal_log_items for select
  to authenticated
  using (
    exists (
      select 1
      from public.meal_logs
      where meal_logs.id = meal_log_items.meal_log_id
        and meal_logs.user_id = (select auth.uid())
    )
  );

create function public.add_meal_item(
  p_idempotency_key uuid,
  p_log_date date,
  p_meal_type text,
  p_food_id uuid,
  p_serving_id uuid,
  p_quantity_grams numeric,
  p_language text default 'en'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_payload jsonb;
  v_existing_payload jsonb;
  v_existing_result jsonb;
  v_existing_operation text;
  v_row_count integer;
  v_meal_log_id uuid;
  v_item_id uuid;
  v_result jsonb;
  v_food_name text;
  v_serving_name text;
  v_nutrition record;
  v_calories numeric;
  v_protein numeric;
  v_carbohydrates numeric;
  v_fat numeric;
  v_fibre numeric;
  v_sugar numeric;
  v_sodium numeric;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'An idempotency key is required'
      using errcode = '22023';
  end if;
  if p_log_date is null then
    raise exception 'A local diary date is required'
      using errcode = '22023';
  end if;
  if p_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack') then
    raise exception 'Invalid meal type'
      using errcode = '22023';
  end if;
  if p_language not in ('en', 'hi', 'mr') then
    raise exception 'Unsupported meal language'
      using errcode = '22023';
  end if;
  if p_quantity_grams is null or p_quantity_grams <= 0 or p_quantity_grams > 10000 then
    raise exception 'Quantity must be greater than zero and at most 10000 grams'
      using errcode = '22023';
  end if;

  v_payload := jsonb_build_object(
    'log_date', p_log_date,
    'meal_type', p_meal_type,
    'food_id', p_food_id,
    'serving_id', p_serving_id,
    'quantity_grams', p_quantity_grams,
    'language', p_language
  );

  select mutation.payload, mutation.result_payload, mutation.operation
    into v_existing_payload, v_existing_result, v_existing_operation
  from public.meal_mutation_keys as mutation
  where mutation.user_id = v_user_id
    and mutation.idempotency_key = p_idempotency_key;

  if found then
    if v_existing_operation <> 'add_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  insert into public.meal_mutation_keys (
    user_id,
    idempotency_key,
    operation,
    payload
  )
  values (
    v_user_id,
    p_idempotency_key,
    'add_meal_item',
    v_payload
  )
  on conflict (user_id, idempotency_key) do nothing;

  get diagnostics v_row_count = row_count;
  if v_row_count = 0 then
    select mutation.payload, mutation.result_payload, mutation.operation
      into v_existing_payload, v_existing_result, v_existing_operation
    from public.meal_mutation_keys as mutation
    where mutation.user_id = v_user_id
      and mutation.idempotency_key = p_idempotency_key;

    if v_existing_operation <> 'add_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  if not exists (
    select 1
    from public.food_catalog_items
    where id = p_food_id
      and is_active
  ) then
    raise exception 'Food does not exist or is inactive'
      using errcode = '23503';
  end if;

  select
    coalesce(
      max(translation.name) filter (where translation.language_code = p_language),
      max(translation.name) filter (where translation.language_code = 'en'),
      max(translation.name)
    )
  into v_food_name
  from public.food_catalog_translations as translation
  where translation.food_id = p_food_id;

  if v_food_name is null then
    raise exception 'Food name is unavailable'
      using errcode = '23514';
  end if;

  if p_serving_id is not null then
    select
      case p_language
        when 'hi' then servings.name_hi
        when 'mr' then servings.name_mr
        else servings.name_en
      end
    into v_serving_name
    from public.food_catalog_servings as servings
    where servings.id = p_serving_id
      and servings.food_id = p_food_id;

    if v_serving_name is null then
      raise exception 'Serving does not belong to the selected food'
        using errcode = '23514';
    end if;
  end if;

  select nutrition.*
  into v_nutrition
  from public.food_catalog_nutrition as nutrition
  where nutrition.food_id = p_food_id
  order by nutrition.created_at desc
  limit 1;

  if v_nutrition.id is null then
    raise exception 'Nutrition provenance is unavailable'
      using errcode = '23514';
  end if;

  v_calories := case
    when v_nutrition.energy_kcal_per_100g is null then null
    else (v_nutrition.energy_kcal_per_100g * p_quantity_grams / 100)
  end;
  v_protein := case
    when v_nutrition.protein_g_per_100g is null then null
    else (v_nutrition.protein_g_per_100g * p_quantity_grams / 100)
  end;
  v_carbohydrates := case
    when v_nutrition.carbohydrates_g_per_100g is null then null
    else (v_nutrition.carbohydrates_g_per_100g * p_quantity_grams / 100)
  end;
  v_fat := case
    when v_nutrition.fat_g_per_100g is null then null
    else (v_nutrition.fat_g_per_100g * p_quantity_grams / 100)
  end;
  v_fibre := case
    when v_nutrition.fiber_g_per_100g is null then null
    else (v_nutrition.fiber_g_per_100g * p_quantity_grams / 100)
  end;
  v_sugar := case
    when v_nutrition.sugars_g_per_100g is null then null
    else (v_nutrition.sugars_g_per_100g * p_quantity_grams / 100)
  end;
  v_sodium := case
    when v_nutrition.sodium_mg_per_100g is null then null
    else (v_nutrition.sodium_mg_per_100g * p_quantity_grams / 100)
  end;

  insert into public.meal_logs (user_id, log_date, meal_type)
  values (v_user_id, p_log_date, p_meal_type)
  on conflict (user_id, log_date, meal_type) do nothing;

  select log.id
  into v_meal_log_id
  from public.meal_logs as log
  where log.user_id = v_user_id
    and log.log_date = p_log_date
    and log.meal_type = p_meal_type;

  insert into public.meal_log_items (
    meal_log_id,
    food_id,
    serving_id,
    food_name_snapshot,
    serving_name_snapshot,
    quantity_grams,
    energy_kcal_basis_per_100g,
    protein_g_basis_per_100g,
    carbohydrates_g_basis_per_100g,
    fat_g_basis_per_100g,
    fiber_g_basis_per_100g,
    sugars_g_basis_per_100g,
    sodium_mg_basis_per_100g,
    calories_snapshot,
    protein_snapshot,
    carbohydrates_snapshot,
    fat_snapshot,
    fibre_snapshot,
    sugar_snapshot,
    sodium_snapshot,
    source_id,
    source_reference,
    data_status,
    source_context
  )
  values (
    v_meal_log_id,
    p_food_id,
    p_serving_id,
    v_food_name,
    v_serving_name,
    p_quantity_grams,
    v_nutrition.energy_kcal_per_100g,
    v_nutrition.protein_g_per_100g,
    v_nutrition.carbohydrates_g_per_100g,
    v_nutrition.fat_g_per_100g,
    v_nutrition.fiber_g_per_100g,
    v_nutrition.sugars_g_per_100g,
    v_nutrition.sodium_mg_per_100g,
    v_calories,
    v_protein,
    v_carbohydrates,
    v_fat,
    v_fibre,
    v_sugar,
    v_sodium,
    v_nutrition.source_id,
    v_nutrition.source_reference,
    v_nutrition.data_status,
    v_nutrition.source_context
  )
  returning id into v_item_id;

  select jsonb_build_object(
    'meal_log_id', v_meal_log_id,
    'meal_item',
    jsonb_build_object(
      'id', item.id,
      'meal_log_id', item.meal_log_id,
      'food_id', item.food_id,
      'serving_id', item.serving_id,
      'food_name_snapshot', item.food_name_snapshot,
      'serving_name_snapshot', item.serving_name_snapshot,
      'quantity_grams', item.quantity_grams,
      'calories_snapshot', item.calories_snapshot,
      'protein_snapshot', item.protein_snapshot,
      'carbohydrates_snapshot', item.carbohydrates_snapshot,
      'fat_snapshot', item.fat_snapshot,
      'fibre_snapshot', item.fibre_snapshot,
      'sugar_snapshot', item.sugar_snapshot,
      'sodium_snapshot', item.sodium_snapshot,
      'source_id', item.source_id,
      'source_reference', item.source_reference,
      'data_status', item.data_status,
      'source_context', item.source_context,
      'created_at', item.created_at,
      'updated_at', item.updated_at
    )
  )
  into v_result
  from public.meal_log_items as item
  where item.id = v_item_id;

  update public.meal_mutation_keys
  set result_payload = v_result
  where user_id = v_user_id
    and idempotency_key = p_idempotency_key;

  return v_result;
end;
$$;

create function public.update_meal_item(
  p_idempotency_key uuid,
  p_item_id uuid,
  p_quantity_grams numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_payload jsonb;
  v_existing_payload jsonb;
  v_existing_result jsonb;
  v_existing_operation text;
  v_row_count integer;
  v_owner_id uuid;
  v_meal_log_id uuid;
  v_result jsonb;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required'
      using errcode = '22023';
  end if;
  if p_quantity_grams is null or p_quantity_grams <= 0 or p_quantity_grams > 10000 then
    raise exception 'Quantity must be greater than zero and at most 10000 grams'
      using errcode = '22023';
  end if;

  v_payload := jsonb_build_object(
    'item_id', p_item_id,
    'quantity_grams', p_quantity_grams
  );

  select mutation.payload, mutation.result_payload, mutation.operation
    into v_existing_payload, v_existing_result, v_existing_operation
  from public.meal_mutation_keys as mutation
  where mutation.user_id = v_user_id
    and mutation.idempotency_key = p_idempotency_key;

  if found then
    if v_existing_operation <> 'update_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  insert into public.meal_mutation_keys (
    user_id,
    idempotency_key,
    operation,
    payload
  )
  values (
    v_user_id,
    p_idempotency_key,
    'update_meal_item',
    v_payload
  )
  on conflict (user_id, idempotency_key) do nothing;

  get diagnostics v_row_count = row_count;
  if v_row_count = 0 then
    select mutation.payload, mutation.result_payload, mutation.operation
      into v_existing_payload, v_existing_result, v_existing_operation
    from public.meal_mutation_keys as mutation
    where mutation.user_id = v_user_id
      and mutation.idempotency_key = p_idempotency_key;

    if v_existing_operation <> 'update_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  select meal.user_id, item.meal_log_id
    into v_owner_id, v_meal_log_id
  from public.meal_log_items as item
  join public.meal_logs as meal on meal.id = item.meal_log_id
  where item.id = p_item_id
  for update of item, meal;

  if v_owner_id is null then
    raise exception 'Meal item does not exist'
      using errcode = '23503';
  end if;
  if v_owner_id <> v_user_id then
    raise exception 'Cannot modify another user''s meal item'
      using errcode = '42501';
  end if;

  update public.meal_log_items
  set
    quantity_grams = p_quantity_grams,
    calories_snapshot = case
      when energy_kcal_basis_per_100g is null then null
      else energy_kcal_basis_per_100g * p_quantity_grams / 100
    end,
    protein_snapshot = case
      when protein_g_basis_per_100g is null then null
      else protein_g_basis_per_100g * p_quantity_grams / 100
    end,
    carbohydrates_snapshot = case
      when carbohydrates_g_basis_per_100g is null then null
      else carbohydrates_g_basis_per_100g * p_quantity_grams / 100
    end,
    fat_snapshot = case
      when fat_g_basis_per_100g is null then null
      else fat_g_basis_per_100g * p_quantity_grams / 100
    end,
    fibre_snapshot = case
      when fiber_g_basis_per_100g is null then null
      else fiber_g_basis_per_100g * p_quantity_grams / 100
    end,
    sugar_snapshot = case
      when sugars_g_basis_per_100g is null then null
      else sugars_g_basis_per_100g * p_quantity_grams / 100
    end,
    sodium_snapshot = case
      when sodium_mg_basis_per_100g is null then null
      else sodium_mg_basis_per_100g * p_quantity_grams / 100
    end
  where id = p_item_id;

  select jsonb_build_object(
    'meal_log_id', v_meal_log_id,
    'meal_item',
    jsonb_build_object(
      'id', item.id,
      'meal_log_id', item.meal_log_id,
      'food_id', item.food_id,
      'serving_id', item.serving_id,
      'food_name_snapshot', item.food_name_snapshot,
      'serving_name_snapshot', item.serving_name_snapshot,
      'quantity_grams', item.quantity_grams,
      'calories_snapshot', item.calories_snapshot,
      'protein_snapshot', item.protein_snapshot,
      'carbohydrates_snapshot', item.carbohydrates_snapshot,
      'fat_snapshot', item.fat_snapshot,
      'fibre_snapshot', item.fibre_snapshot,
      'sugar_snapshot', item.sugar_snapshot,
      'sodium_snapshot', item.sodium_snapshot,
      'source_id', item.source_id,
      'source_reference', item.source_reference,
      'data_status', item.data_status,
      'source_context', item.source_context,
      'created_at', item.created_at,
      'updated_at', item.updated_at
    )
  )
  into v_result
  from public.meal_log_items as item
  where item.id = p_item_id;

  update public.meal_mutation_keys
  set result_payload = v_result
  where user_id = v_user_id
    and idempotency_key = p_idempotency_key;

  return v_result;
end;
$$;

create function public.delete_meal_item(
  p_idempotency_key uuid,
  p_item_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_payload jsonb;
  v_existing_payload jsonb;
  v_existing_result jsonb;
  v_existing_operation text;
  v_row_count integer;
  v_owner_id uuid;
  v_meal_log_id uuid;
  v_result jsonb;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required'
      using errcode = '22023';
  end if;

  v_payload := jsonb_build_object('item_id', p_item_id);

  select mutation.payload, mutation.result_payload, mutation.operation
    into v_existing_payload, v_existing_result, v_existing_operation
  from public.meal_mutation_keys as mutation
  where mutation.user_id = v_user_id
    and mutation.idempotency_key = p_idempotency_key;

  if found then
    if v_existing_operation <> 'delete_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  insert into public.meal_mutation_keys (
    user_id,
    idempotency_key,
    operation,
    payload
  )
  values (
    v_user_id,
    p_idempotency_key,
    'delete_meal_item',
    v_payload
  )
  on conflict (user_id, idempotency_key) do nothing;

  get diagnostics v_row_count = row_count;
  if v_row_count = 0 then
    select mutation.payload, mutation.result_payload, mutation.operation
      into v_existing_payload, v_existing_result, v_existing_operation
    from public.meal_mutation_keys as mutation
    where mutation.user_id = v_user_id
      and mutation.idempotency_key = p_idempotency_key;

    if v_existing_operation <> 'delete_meal_item' or v_existing_payload <> v_payload then
      raise exception 'Idempotency key reused with a different mutation payload'
        using errcode = '23505';
    end if;
    if v_existing_result is not null then
      return v_existing_result;
    end if;
  end if;

  select meal.user_id, item.meal_log_id
    into v_owner_id, v_meal_log_id
  from public.meal_log_items as item
  join public.meal_logs as meal on meal.id = item.meal_log_id
  where item.id = p_item_id
  for update of item, meal;

  if v_owner_id is null then
    raise exception 'Meal item does not exist'
      using errcode = '23503';
  end if;
  if v_owner_id <> v_user_id then
    raise exception 'Cannot delete another user''s meal item'
      using errcode = '42501';
  end if;

  delete from public.meal_log_items
  where id = p_item_id;

  if not exists (
    select 1
    from public.meal_log_items
    where meal_log_id = v_meal_log_id
  ) then
    delete from public.meal_logs
    where id = v_meal_log_id
      and user_id = v_user_id;
  end if;

  v_result := jsonb_build_object(
    'meal_log_id', v_meal_log_id,
    'deleted_item_id', p_item_id,
    'deleted', true
  );

  update public.meal_mutation_keys
  set result_payload = v_result
  where user_id = v_user_id
    and idempotency_key = p_idempotency_key;

  return v_result;
end;
$$;

create function public.get_daily_meals(p_log_date date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', meal.id,
        'log_date', meal.log_date,
        'meal_type', meal.meal_type,
        'notes', meal.notes,
        'created_at', meal.created_at,
        'updated_at', meal.updated_at,
        'items',
        (
          select jsonb_agg(
            jsonb_build_object(
              'id', item.id,
              'meal_log_id', item.meal_log_id,
              'food_id', item.food_id,
              'serving_id', item.serving_id,
              'food_name_snapshot', item.food_name_snapshot,
              'serving_name_snapshot', item.serving_name_snapshot,
              'quantity_grams', item.quantity_grams,
              'energy_kcal_basis_per_100g', item.energy_kcal_basis_per_100g,
              'protein_g_basis_per_100g', item.protein_g_basis_per_100g,
              'carbohydrates_g_basis_per_100g', item.carbohydrates_g_basis_per_100g,
              'fat_g_basis_per_100g', item.fat_g_basis_per_100g,
              'fiber_g_basis_per_100g', item.fiber_g_basis_per_100g,
              'sugars_g_basis_per_100g', item.sugars_g_basis_per_100g,
              'sodium_mg_basis_per_100g', item.sodium_mg_basis_per_100g,
              'calories_snapshot', item.calories_snapshot,
              'protein_snapshot', item.protein_snapshot,
              'carbohydrates_snapshot', item.carbohydrates_snapshot,
              'fat_snapshot', item.fat_snapshot,
              'fibre_snapshot', item.fibre_snapshot,
              'sugar_snapshot', item.sugar_snapshot,
              'sodium_snapshot', item.sodium_snapshot,
              'source_id', item.source_id,
              'source_reference', item.source_reference,
              'data_status', item.data_status,
              'source_context', item.source_context,
              'created_at', item.created_at,
              'updated_at', item.updated_at
            )
            order by item.created_at, item.id
          )
          from public.meal_log_items as item
          where item.meal_log_id = meal.id
        )
      )
      order by
        array_position(
          array['breakfast', 'lunch', 'dinner', 'snack']::text[],
          meal.meal_type
        ),
        meal.created_at
    ),
    '[]'::jsonb
  )
  from public.meal_logs as meal
  where meal.user_id = auth.uid()
    and meal.log_date = p_log_date;
$$;

revoke all on function public.add_meal_item(uuid, date, text, uuid, uuid, numeric, text) from public, anon, service_role;
grant execute on function public.add_meal_item(uuid, date, text, uuid, uuid, numeric, text) to authenticated;

revoke all on function public.update_meal_item(uuid, uuid, numeric) from public, anon, service_role;
grant execute on function public.update_meal_item(uuid, uuid, numeric) to authenticated;

revoke all on function public.delete_meal_item(uuid, uuid) from public, anon, service_role;
grant execute on function public.delete_meal_item(uuid, uuid) to authenticated;

revoke all on function public.get_daily_meals(date) from public, anon, service_role;
grant execute on function public.get_daily_meals(date) to authenticated;
