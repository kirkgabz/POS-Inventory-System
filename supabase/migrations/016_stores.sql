-- =====================================================================
--  016 — Multiple stores
--
--  • stores: store owners add stores by name.
--  • store_members: which staff work at which store. Store owners can
--    open every store; staff only the stores they are assigned to.
--  • Every store keeps its own: products (+ recipes, add-ons, combos),
--    stock movements, inventory log, sales, payment accounts, receipt
--    details and time-clock records.
--  • Everything that exists today moves into the first store, and every
--    current staff member is assigned to it, so nothing changes for them.
--  Run once in Supabase → SQL Editor (after 015). It runs as one
--  transaction: if anything fails, nothing is changed.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) Stores + who works where
-- ---------------------------------------------------------------------
create table if not exists public.stores (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.store_members (
  store_id    uuid not null references public.stores(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index if not exists store_members_user_idx on public.store_members (user_id);

-- Can the signed-in person open this store?
create or replace function public.can_access_store(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.is_admin()
    or exists (select 1 from store_members m where m.store_id = p_store and m.user_id = auth.uid())
  );
$$;
grant execute on function public.can_access_store(uuid) to authenticated;

alter table public.stores        enable row level security;
alter table public.store_members enable row level security;

drop policy if exists "stores: read" on public.stores;
create policy "stores: read" on public.stores
  for select to authenticated using (public.can_access_store(id));
drop policy if exists "stores: owner insert" on public.stores;
create policy "stores: owner insert" on public.stores
  for insert to authenticated with check (public.is_admin());
drop policy if exists "stores: owner update" on public.stores;
create policy "stores: owner update" on public.stores
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "stores: owner delete" on public.stores;
create policy "stores: owner delete" on public.stores
  for delete to authenticated using (public.is_admin());

drop policy if exists "store_members: read" on public.store_members;
create policy "store_members: read" on public.store_members
  for select to authenticated using (public.is_admin() or user_id = auth.uid());
drop policy if exists "store_members: owner insert" on public.store_members;
create policy "store_members: owner insert" on public.store_members
  for insert to authenticated with check (public.is_admin());
drop policy if exists "store_members: owner delete" on public.store_members;
create policy "store_members: owner delete" on public.store_members
  for delete to authenticated using (public.is_admin());

-- The first store: named after the receipt's business name if there is one
do $$
declare v_name text;
begin
  if not exists (select 1 from stores) then
    select nullif(trim(business_name), '') into v_name from receipt_settings where id = 1;
    insert into stores (name, created_by)
    values (left(coalesce(v_name, 'Main store'), 60),
            (select id from profiles where role = 'admin' order by created_at limit 1));
  end if;
end $$;

-- Every current staff member works at the first store
insert into store_members (store_id, user_id)
select (select id from stores order by created_at limit 1), p.id
from profiles p
where p.role = 'staff'
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2) store_id on everything a store owns (existing rows → first store)
-- ---------------------------------------------------------------------
do $$
declare
  v_first uuid := (select id from stores order by created_at limit 1);
  t text;
begin
  foreach t in array array['products', 'sales', 'stock_movements', 'product_activity', 'payment_accounts',
                           'attendance', 'recipe_items', 'menu_options', 'menu_option_items', 'combo_items',
                           'notifications'] loop
    execute format('alter table public.%I add column if not exists store_id uuid references public.stores(id) on delete %s',
                   t, case when t in ('products', 'sales') then 'restrict'
                           when t in ('attendance', 'product_activity', 'notifications') then 'set null'
                           else 'cascade' end);
    -- backfill without firing triggers (keeps "last updated" times and the logs untouched)
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set store_id = $1 where store_id is null', t) using v_first;
    execute format('alter table public.%I enable trigger user', t);
    execute format('create index if not exists %I on public.%I (store_id)', t || '_store_idx', t);
  end loop;
end $$;

-- notifications about a product: tag them with that product's store
update public.notifications n set store_id = p.store_id
from public.products p where p.id = n.product_id and n.store_id is distinct from p.store_id;

alter table public.products          alter column store_id set not null;
alter table public.sales             alter column store_id set not null;
alter table public.stock_movements   alter column store_id set not null;
alter table public.payment_accounts  alter column store_id set not null;
alter table public.recipe_items      alter column store_id set not null;
alter table public.menu_options      alter column store_id set not null;
alter table public.menu_option_items alter column store_id set not null;
alter table public.combo_items       alter column store_id set not null;

-- Barcodes and word codes are unique inside a store (the same item can be in two stores)
do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.products'::regclass and con.contype = 'u'
      and (select array_agg(a.attname::text order by a.attname) from unnest(con.conkey) k
           join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k) in (array['barcode'], array['word_code'])
  loop
    execute format('alter table public.products drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists products_store_barcode_key   on public.products (store_id, barcode)   where barcode is not null;
create unique index if not exists products_store_word_code_key on public.products (store_id, word_code) where word_code is not null;

-- ---------------------------------------------------------------------
-- 3) Child rows take their store from their parent; parts of a recipe,
--    add-on or combo must come from the same store.
-- ---------------------------------------------------------------------
create or replace function public._stamp_store() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_other uuid;
begin
  if tg_table_name = 'stock_movements' then
    select store_id into new.store_id from products where id = new.product_id;
  elsif tg_table_name = 'recipe_items' then
    select store_id into new.store_id from products where id = new.menu_id;
    select store_id into v_other from products where id = new.ingredient_id;
  elsif tg_table_name = 'menu_options' then
    select store_id into new.store_id from products where id = new.menu_id;
  elsif tg_table_name = 'menu_option_items' then
    select store_id into new.store_id from menu_options where id = new.option_id;
    select store_id into v_other from products where id = new.ingredient_id;
  elsif tg_table_name = 'combo_items' then
    select store_id into new.store_id from products where id = new.combo_id;
    select store_id into v_other from products where id = new.component_id;
  elsif tg_table_name = 'notifications' then
    if new.store_id is null and new.product_id is not null then
      select store_id into new.store_id from products where id = new.product_id;
    end if;
    return new;
  end if;
  if v_other is not null and v_other is distinct from new.store_id then
    raise exception 'TB_OTHER_STORE: Ingredients and combo parts must be from the same store.';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['stock_movements', 'recipe_items', 'menu_options', 'menu_option_items', 'combo_items', 'notifications'] loop
    execute format('drop trigger if exists stamp_store on public.%I', t);
    execute format('create trigger stamp_store before insert or update on public.%I for each row execute function public._stamp_store()', t);
  end loop;
end $$;

-- A product can't be moved to another store
create or replace function public._lock_store_id() returns trigger
language plpgsql as $$
begin
  if new.store_id is distinct from old.store_id then
    raise exception 'TB_STORE_LOCKED: Records can''t be moved to another store.';
  end if;
  return new;
end $$;
drop trigger if exists lock_store_id on public.products;
create trigger lock_store_id before update on public.products
  for each row execute function public._lock_store_id();
drop trigger if exists lock_store_id on public.payment_accounts;
create trigger lock_store_id before update on public.payment_accounts
  for each row execute function public._lock_store_id();

-- ---------------------------------------------------------------------
-- 4) Access rules: only the stores you can open
-- ---------------------------------------------------------------------
-- products
drop policy if exists "products: active users read" on public.products;
create policy "products: active users read" on public.products
  for select to authenticated using (public.can_access_store(store_id));
drop policy if exists "products: authorized insert" on public.products;
create policy "products: authorized insert" on public.products
  for insert to authenticated with check (public.can_manage_products() and public.can_access_store(store_id));
drop policy if exists "products: authorized update" on public.products;
create policy "products: authorized update" on public.products
  for update to authenticated
  using (public.can_manage_products() and public.can_access_store(store_id))
  with check (public.can_manage_products() and public.can_access_store(store_id));
-- (delete stays owner-only)

-- recipes, add-ons, combos
do $$
declare t text;
begin
  foreach t in array array['recipe_items', 'menu_options', 'menu_option_items', 'combo_items'] loop
    execute format('drop policy if exists "%1$s: read" on public.%1$I', t);
    execute format('create policy "%1$s: read" on public.%1$I for select using (public.can_access_store(store_id))', t);
    execute format('drop policy if exists "%1$s: manage" on public.%1$I', t);
    execute format('create policy "%1$s: manage" on public.%1$I for all using (public.can_manage_products() and public.can_access_store(store_id)) with check (public.can_manage_products() and public.can_access_store(store_id))', t);
  end loop;
end $$;

-- stock movements
drop policy if exists "stock_movements: read" on public.stock_movements;
create policy "stock_movements: read" on public.stock_movements
  for select to authenticated using (public.can_manage_products() and public.can_access_store(store_id));

-- payment accounts
drop policy if exists "payment_accounts: active users read" on public.payment_accounts;
create policy "payment_accounts: active users read" on public.payment_accounts
  for select to authenticated using (public.can_access_store(store_id));

-- ---------------------------------------------------------------------
-- 5) Receipt details per store
-- ---------------------------------------------------------------------
alter table public.receipt_settings add column if not exists store_id uuid references public.stores(id) on delete cascade;
update public.receipt_settings set store_id = (select id from stores order by created_at limit 1)
where id = 1 and store_id is null;

do $$
declare c record;
begin
  -- the old "only one row" rule
  for c in select conname from pg_constraint
           where conrelid = 'public.receipt_settings'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ~ '\(id = 1\)'
  loop
    execute format('alter table public.receipt_settings drop constraint %I', c.conname);
  end loop;
end $$;
create sequence if not exists public.receipt_settings_id_seq;
select setval('public.receipt_settings_id_seq', greatest((select max(id) from public.receipt_settings), 1));
alter table public.receipt_settings alter column id set default nextval('public.receipt_settings_id_seq');
alter table public.receipt_settings alter column store_id set not null;
create unique index if not exists receipt_settings_store_key on public.receipt_settings (store_id);

drop policy if exists "receipt_settings: active users read" on public.receipt_settings;
create policy "receipt_settings: active users read" on public.receipt_settings
  for select to authenticated using (public.can_access_store(store_id));
drop policy if exists "receipt_settings: owner insert" on public.receipt_settings;
create policy "receipt_settings: owner insert" on public.receipt_settings
  for insert to authenticated with check (public.is_admin());

-- A new store gets its own receipt details, starting with its name
create or replace function public._new_store_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into receipt_settings (store_id, business_name) values (new.id, new.name)
  on conflict (store_id) do nothing;
  return new;
end $$;
drop trigger if exists new_store_receipt on public.stores;
create trigger new_store_receipt after insert on public.stores
  for each row execute function public._new_store_receipt();

-- ---------------------------------------------------------------------
-- 6) Invitations can assign the new staff member to stores
-- ---------------------------------------------------------------------
alter table public.staff_invites add column if not exists store_ids uuid[] not null default '{}';

-- invitations already sent (not used yet) join the first store
update public.staff_invites
set store_ids = array[(select id from stores order by created_at limit 1)]
where used_at is null and cardinality(store_ids) = 0;

create or replace function public._invite_assign_stores() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.used_by is not null and old.used_by is null and cardinality(new.store_ids) > 0 then
    insert into store_members (store_id, user_id)
    select s.id, new.used_by from stores s where s.id = any(new.store_ids)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists invite_assign_stores on public.staff_invites;
create trigger invite_assign_stores after update on public.staff_invites
  for each row execute function public._invite_assign_stores();

-- ---------------------------------------------------------------------
-- 7) Inventory log remembers the store
-- ---------------------------------------------------------------------
create or replace function public.log_product_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_name text; v_role text;
  v_changes jsonb := '{}'::jsonb;
  v_action text;
begin
  -- stock taken by sales is shown in Sales, not here
  if coalesce(current_setting('app.in_sale', true), '') = '1' then return coalesce(new, old); end if;
  select a_id, a_name, a_role into v_id, v_name, v_role from _activity_actor();

  if tg_op = 'INSERT' then
    insert into product_activity (store_id, product_id, product_name, actor_id, actor_name, actor_role, action, stock_change, changes)
    values (new.store_id, new.id, new.name, v_id, v_name, v_role, 'added', nullif(new.stock, 0),
            jsonb_build_object('price', new.price, 'cost', new.cost, 'stock', new.stock, 'unit', new.unit,
                               'pack_size', new.pack_size, 'category', new.category));
    return new;
  end if;

  if tg_op = 'DELETE' then
    insert into product_activity (store_id, product_id, product_name, actor_id, actor_name, actor_role, action, changes)
    values (old.store_id, null, old.name, v_id, v_name, v_role, 'deleted',
            jsonb_build_object('price', old.price, 'stock', old.stock));
    return old;
  end if;

  if new.name                is distinct from old.name                then v_changes := v_changes || jsonb_build_object('name',      jsonb_build_array(old.name, new.name)); end if;
  if new.price               is distinct from old.price               then v_changes := v_changes || jsonb_build_object('price',     jsonb_build_array(old.price, new.price)); end if;
  if new.cost                is distinct from old.cost                then v_changes := v_changes || jsonb_build_object('cost',      jsonb_build_array(old.cost, new.cost)); end if;
  if new.category            is distinct from old.category            then v_changes := v_changes || jsonb_build_object('category',  jsonb_build_array(old.category, new.category)); end if;
  if new.unit                is distinct from old.unit                then v_changes := v_changes || jsonb_build_object('unit',      jsonb_build_array(old.unit, new.unit)); end if;
  if new.pack_size           is distinct from old.pack_size           then v_changes := v_changes || jsonb_build_object('pack_size', jsonb_build_array(old.pack_size, new.pack_size)); end if;
  if new.barcode             is distinct from old.barcode             then v_changes := v_changes || jsonb_build_object('barcode',   jsonb_build_array(old.barcode, new.barcode)); end if;
  if new.word_code           is distinct from old.word_code           then v_changes := v_changes || jsonb_build_object('word_code', jsonb_build_array(old.word_code, new.word_code)); end if;
  if new.low_stock_threshold is distinct from old.low_stock_threshold then v_changes := v_changes || jsonb_build_object('low_stock', jsonb_build_array(old.low_stock_threshold, new.low_stock_threshold)); end if;
  if new.is_active           is distinct from old.is_active           then v_changes := v_changes || jsonb_build_object('active',    jsonb_build_array(old.is_active, new.is_active)); end if;
  if new.image_url           is distinct from old.image_url           then v_changes := v_changes || jsonb_build_object('photo',     jsonb_build_array(old.image_url is not null, new.image_url is not null)); end if;
  if new.description         is distinct from old.description         then v_changes := v_changes || jsonb_build_object('notes',     jsonb_build_array(old.description, new.description)); end if;

  if v_changes = '{}'::jsonb then return new; end if;
  v_action := case when v_changes ? 'price' then 'price' else 'edited' end;

  insert into product_activity (store_id, product_id, product_name, actor_id, actor_name, actor_role, action, changes)
  values (new.store_id, new.id, new.name, v_id, v_name, v_role, v_action, v_changes);
  return new;
end $$;

create or replace function public.log_stock_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_role text; v_pname text;
begin
  if new.reason = 'sale' then return new; end if;
  select name into v_pname from products where id = new.product_id;
  select p.id, coalesce(p.full_name, 'Unknown'), p.role::text into v_id, v_name, v_role
  from profiles p where p.id = coalesce(new.created_by, auth.uid());

  insert into product_activity (store_id, product_id, product_name, actor_id, actor_name, actor_role, action, stock_change, note, created_at)
  values (new.store_id, new.product_id, coalesce(v_pname, 'Product'), v_id, coalesce(v_name, 'System'), v_role,
          case when new.reason = 'waste' then 'waste'
               when new.change < 0 then 'stock_out'
               when new.reason = 'restock' then 'restock' else 'stock_in' end,
          new.change, new.note, new.created_at);
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 8) Stock adjustments: only in a store you can open
-- ---------------------------------------------------------------------
create or replace function public.adjust_stock(
  p_product_id uuid,
  p_change     int,
  p_reason     text default 'restock',
  p_note       text default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare v_new int; v_store uuid;
begin
  if not public.can_manage_products() then raise exception 'Not authorized to adjust stock'; end if;
  select store_id into v_store from products where id = p_product_id;
  if v_store is null then raise exception 'Product not found'; end if;
  if not public.can_access_store(v_store) then raise exception 'You are not assigned to this store'; end if;
  if p_change = 0 then raise exception 'Change cannot be zero'; end if;
  if p_reason not in ('restock', 'adjustment', 'initial', 'waste') then raise exception 'Invalid reason'; end if;
  if p_reason = 'waste' and p_change > 0 then raise exception 'Waste can only remove stock'; end if;

  update products set stock = stock + p_change where id = p_product_id
  returning stock into v_new;
  if v_new < 0 and p_change < 0 and p_reason <> 'waste' then raise exception 'Stock cannot go below zero'; end if;

  insert into stock_movements (product_id, change, reason, note, created_by)
  values (p_product_id, p_change, p_reason, p_note, auth.uid());
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- 9) process_sale: sells from one store (p_store_id)
-- ---------------------------------------------------------------------
drop function if exists public.process_sale(jsonb, numeric, text, numeric, text, text);

create or replace function public.process_sale(
  p_store_id        uuid,
  p_items           jsonb,
  p_amount_paid     numeric,
  p_payment_method  text default 'cash',
  p_discount        numeric default 0,
  p_payment_account text default null,
  p_payment_ref     text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sale_id  uuid;
  v_receipt  text;
  v_item     jsonb;
  v_prod     products%rowtype;
  v_comp     record;
  v_qty      int;
  v_opts     uuid[];
  v_optrows  jsonb;
  v_delta    numeric;
  v_unit     numeric;
  v_cost     numeric;
  v_name     text;
  v_res      jsonb;
  v_subtotal numeric := 0;
  v_discount numeric;
  v_total    numeric;
  v_short    jsonb := '[]'::jsonb;
  v_me       profiles%rowtype;
  v_store    text;
begin
  if not public.is_active_user() then raise exception 'Not authorized'; end if;
  if p_store_id is null or not public.can_access_store(p_store_id) then
    raise exception 'You are not assigned to this store';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'Cart is empty'; end if;
  if coalesce(p_payment_method, 'cash') not in ('cash', 'ewallet', 'bank') then
    raise exception 'Invalid payment method';
  end if;

  perform set_config('app.in_sale', '1', true);

  v_receipt := 'R' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('receipt_seq')::text, 5, '0');
  insert into sales (store_id, receipt_no, cashier_id, payment_method, payment_account, payment_ref)
  values (p_store_id, v_receipt, auth.uid(), coalesce(p_payment_method, 'cash'),
          nullif(trim(p_payment_account), ''), nullif(trim(p_payment_ref), ''))
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Invalid quantity'; end if;

    select * into v_prod from products
    where id = (v_item->>'product_id')::uuid and is_active and store_id = p_store_id
    for update;
    if not found then raise exception 'A product in the order no longer exists in this store'; end if;
    if v_prod.kind = 'ingredient' then
      raise exception '"%" is an ingredient and can''t be sold at the register', v_prod.name;
    end if;

    v_opts := array(select jsonb_array_elements_text(coalesce(v_item->'options', '[]'::jsonb))::uuid);
    v_optrows := '[]'::jsonb;
    v_delta := 0;
    v_name := v_prod.name;

    if cardinality(v_opts) > 0 then
      if v_prod.kind <> 'menu' then raise exception 'Options are only for menu items'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'price', o.price_delta) order by o.sort, o.name), '[]'::jsonb),
             coalesce(sum(o.price_delta), 0)
        into v_optrows, v_delta
      from menu_options o where o.menu_id = v_prod.id and o.id = any(v_opts);
      if jsonb_array_length(v_optrows) <> cardinality(v_opts) then
        raise exception 'An option for "%" was changed — remove it from the order and add it again', v_prod.name;
      end if;
      v_name := v_prod.name || ' (' || (select string_agg(x->>'name', ', ') from jsonb_array_elements(v_optrows) x) || ')';
    end if;

    v_unit := greatest(v_prod.price + v_delta, 0);

    if v_prod.kind = 'menu' then
      v_res := _consume_menu(v_prod.id, v_opts, v_qty, v_sale_id, v_name);
      v_cost := (v_res->>'cost')::numeric;
      v_short := v_short || (v_res->'short');

    elsif v_prod.kind = 'combo' then
      v_cost := 0;
      for v_comp in
        select c.qty, p.id, p.name, p.kind, p.unit, p.cost
        from combo_items c join products p on p.id = c.component_id
        where c.combo_id = v_prod.id
        order by p.id
      loop
        if v_comp.kind = 'menu' then
          v_res := _consume_menu(v_comp.id, '{}', v_comp.qty * v_qty, v_sale_id, v_comp.name || ' in ' || v_prod.name);
          v_cost := v_cost + (v_res->>'cost')::numeric * v_comp.qty;
          v_short := v_short || (v_res->'short');
        elsif v_comp.kind in ('item', 'ingredient') then
          perform 1 from products where id = v_comp.id for update;
          if (select stock from products where id = v_comp.id) < v_comp.qty * v_qty then
            v_short := v_short || jsonb_build_object('menu', v_prod.name, 'ingredient', v_comp.name, 'unit', v_comp.unit,
                                                     'need', v_comp.qty * v_qty, 'had', (select stock from products where id = v_comp.id));
          end if;
          update products set stock = stock - v_comp.qty * v_qty where id = v_comp.id;
          insert into stock_movements (product_id, change, reason, note, ref_id, created_by)
          values (v_comp.id, -(v_comp.qty * v_qty), 'sale', format('%s × %s', v_qty, v_prod.name), v_sale_id, auth.uid());
          v_cost := v_cost + v_comp.cost * v_comp.qty;
        end if;
      end loop;

    else
      if v_prod.stock < v_qty then
        raise exception 'Not enough stock for "%" (only % left)', v_prod.name, v_prod.stock;
      end if;
      update products set stock = stock - v_qty where id = v_prod.id;
      insert into stock_movements (product_id, change, reason, ref_id, created_by)
      values (v_prod.id, -v_qty, 'sale', v_sale_id, auth.uid());
      v_cost := v_prod.cost;
    end if;

    insert into sale_items (sale_id, product_id, name, unit_price, unit_cost, quantity, line_total, options)
    values (v_sale_id, v_prod.id, v_name, v_unit, v_cost, v_qty, v_unit * v_qty, v_optrows);

    v_subtotal := v_subtotal + v_unit * v_qty;
  end loop;

  v_discount := least(greatest(coalesce(p_discount, 0), 0), v_subtotal);
  v_total    := v_subtotal - v_discount;
  if coalesce(p_amount_paid, 0) < v_total then
    raise exception 'Amount paid is less than the total';
  end if;

  update sales set subtotal = v_subtotal, discount = v_discount, total = v_total,
                   amount_paid = p_amount_paid, change_due = p_amount_paid - v_total
  where id = v_sale_id;

  if jsonb_array_length(v_short) > 0 then
    select * into v_me from profiles where id = auth.uid();
    select name into v_store from stores where id = p_store_id;
    insert into notifications (recipient_id, actor_id, actor_name, type, title, message, data, store_id)
    select p.id, v_me.id, v_me.full_name, 'ingredient_short', 'Stock ran short',
           format('%s sold %s while %s ran short at %s (receipt %s). Count and restock.',
                  coalesce(v_me.full_name, 'Someone'),
                  (select string_agg(distinct s->>'menu', ', ') from jsonb_array_elements(v_short) s),
                  (select string_agg(distinct s->>'ingredient', ', ') from jsonb_array_elements(v_short) s),
                  v_store, v_receipt),
           jsonb_build_object('receipt_no', v_receipt, 'short', v_short),
           p_store_id
    from profiles p where p.role = 'admin' and p.is_active;
  end if;

  return jsonb_build_object(
    'sale_id', v_sale_id, 'receipt_no', v_receipt, 'subtotal', v_subtotal,
    'discount', v_discount, 'total', v_total, 'amount_paid', p_amount_paid,
    'change', p_amount_paid - v_total, 'short', v_short);
end $$;

revoke all on function public.process_sale(uuid, jsonb, numeric, text, numeric, text, text) from public, anon;
grant execute on function public.process_sale(uuid, jsonb, numeric, text, numeric, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 10) Time clock remembers which store the shift was at
-- ---------------------------------------------------------------------
drop function if exists public.clock_in(float8[]);
create or replace function public.clock_in(p_descriptor float8[] default null, p_store_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tz text; v_method text; v_dist float8; v_row attendance%rowtype;
begin
  if not public.is_active_user() then raise exception 'Not authorized'; end if;
  if public.is_admin() then raise exception 'TB_OWNER_NO_DTR: Store owners don''t use the time clock — it is for staff.'; end if;
  if p_store_id is null or not public.can_access_store(p_store_id) then
    raise exception 'TB_NO_STORE: You are not assigned to this store.';
  end if;
  if exists (select 1 from attendance where user_id = auth.uid() and time_out is null) then
    raise exception 'TB_ALREADY_IN: You are already timed in.';
  end if;
  select o_method, o_distance into v_method, v_dist from public._dtr_verify(p_descriptor, 'in');
  select timezone into v_tz from app_settings where id = 1;
  insert into attendance (user_id, store_id, work_date, time_in, method_in, distance_in)
  values (auth.uid(), p_store_id, (now() at time zone coalesce(v_tz, 'Asia/Manila'))::date, now(), v_method, v_dist)
  returning * into v_row;
  return to_jsonb(v_row);
end $$;
revoke all on function public.clock_in(float8[], uuid) from public, anon;
grant execute on function public.clock_in(float8[], uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 11) Live updates
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['stores', 'store_members'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
