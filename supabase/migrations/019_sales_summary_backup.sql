-- =====================================================================
--  019 — Sales summary backup
--
--  A small, permanent copy of the sales totals that stays even if old
--  detailed receipts are ever cleaned up to free space.
--  • sales_summary_daily    — one row per store · day · cashier · payment
--  • sales_summary_products — one row per store · month · cashier · product
--  Every finished sale is added automatically. Existing sales are copied in
--  once, below. Nothing in sales / sale_items is changed or deleted.
--  Days are counted in Philippine time (Asia/Manila).
--  Run once in Supabase → SQL Editor (after 018).
-- =====================================================================

begin;

create table if not exists public.sales_summary_daily (
  store_id       uuid    not null references public.stores(id) on delete cascade,
  day            date    not null,
  cashier_key    text    not null,               -- cashier id, or "name:<name>" if the account is gone
  cashier_name   text,
  cashier_role   text,
  payment_method text    not null,
  transactions   integer not null default 0,
  items          integer not null default 0,
  subtotal       numeric(14,2) not null default 0,
  discount       numeric(14,2) not null default 0,
  revenue        numeric(14,2) not null default 0,
  cost           numeric(14,2) not null default 0,
  updated_at     timestamptz   not null default now(),
  primary key (store_id, day, cashier_key, payment_method)
);

create table if not exists public.sales_summary_products (
  store_id     uuid    not null references public.stores(id) on delete cascade,
  month        date    not null,                 -- first day of the month
  cashier_key  text    not null,
  product_name text    not null,
  qty          integer not null default 0,
  revenue      numeric(14,2) not null default 0,
  cost         numeric(14,2) not null default 0,
  primary key (store_id, month, cashier_key, product_name)
);

-- Read rules match the Sales page: owners see their stores, staff see only their own sales.
alter table public.sales_summary_daily    enable row level security;
alter table public.sales_summary_products enable row level security;

drop policy if exists "sales_summary_daily: read" on public.sales_summary_daily;
create policy "sales_summary_daily: read" on public.sales_summary_daily
  for select to authenticated
  using (public.can_access_store(store_id) and (public.is_admin() or cashier_key = auth.uid()::text));

drop policy if exists "sales_summary_products: read" on public.sales_summary_products;
create policy "sales_summary_products: read" on public.sales_summary_products
  for select to authenticated
  using (public.can_access_store(store_id) and (public.is_admin() or cashier_key = auth.uid()::text));

revoke insert, update, delete on public.sales_summary_daily, public.sales_summary_products from anon, authenticated;
grant select on public.sales_summary_daily, public.sales_summary_products to authenticated;

-- ---------------------------------------------------------------------
-- Add one finished sale to the summary
-- ---------------------------------------------------------------------
create or replace function public._summarise_sale(p_sale uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  s       sales%rowtype;
  v_day   date;
  v_key   text;
  v_items integer;
  v_cost  numeric;
begin
  select * into s from sales where id = p_sale;
  if not found or s.store_id is null then return; end if;

  v_day := (s.created_at at time zone 'Asia/Manila')::date;
  v_key := coalesce(s.cashier_id::text, 'name:' || coalesce(nullif(s.cashier_name, ''), 'Unknown'));

  select coalesce(sum(quantity), 0), coalesce(sum(coalesce(unit_cost, 0) * quantity), 0)
    into v_items, v_cost
    from sale_items where sale_id = p_sale;

  insert into sales_summary_daily as d
    (store_id, day, cashier_key, cashier_name, cashier_role, payment_method,
     transactions, items, subtotal, discount, revenue, cost)
  values
    (s.store_id, v_day, v_key, s.cashier_name, s.cashier_role, coalesce(s.payment_method, 'cash'),
     1, v_items, s.subtotal, s.discount, s.total, v_cost)
  on conflict (store_id, day, cashier_key, payment_method) do update set
    transactions = d.transactions + 1,
    items        = d.items + excluded.items,
    subtotal     = d.subtotal + excluded.subtotal,
    discount     = d.discount + excluded.discount,
    revenue      = d.revenue + excluded.revenue,
    cost         = d.cost + excluded.cost,
    cashier_name = coalesce(excluded.cashier_name, d.cashier_name),
    cashier_role = coalesce(excluded.cashier_role, d.cashier_role),
    updated_at   = now();

  insert into sales_summary_products as p (store_id, month, cashier_key, product_name, qty, revenue, cost)
  select s.store_id, date_trunc('month', v_day)::date, v_key, i.name,
         sum(i.quantity), sum(i.line_total), sum(coalesce(i.unit_cost, 0) * i.quantity)
    from sale_items i where i.sale_id = p_sale
   group by i.name
  on conflict (store_id, month, cashier_key, product_name) do update set
    qty     = p.qty + excluded.qty,
    revenue = p.revenue + excluded.revenue,
    cost    = p.cost + excluded.cost;
end $$;
revoke all on function public._summarise_sale(uuid) from public, anon, authenticated;

-- Runs when the sale is committed, so its items and final totals are in place.
create or replace function public._sales_summary_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._summarise_sale(new.id);
  return null;
end $$;

-- ---------------------------------------------------------------------
-- Copy existing sales in once (only if the summary is still empty)
-- ---------------------------------------------------------------------
lock table public.sales in share row exclusive mode;

drop trigger if exists sales_summary on public.sales;
create constraint trigger sales_summary after insert on public.sales
  deferrable initially deferred
  for each row execute function public._sales_summary_trg();

do $$
begin
  if exists (select 1 from sales_summary_daily) or exists (select 1 from sales_summary_products) then
    raise notice 'Summary already has data — skipping the copy of existing sales.';
    return;
  end if;

  insert into sales_summary_daily
    (store_id, day, cashier_key, cashier_name, cashier_role, payment_method,
     transactions, items, subtotal, discount, revenue, cost)
  select s.store_id, k.day, k.ckey, max(s.cashier_name), max(s.cashier_role), coalesce(s.payment_method, 'cash'),
         count(*), coalesce(sum(i.items), 0), sum(s.subtotal), sum(s.discount), sum(s.total), coalesce(sum(i.cost), 0)
    from sales s
    cross join lateral (select (s.created_at at time zone 'Asia/Manila')::date as day,
                               coalesce(s.cashier_id::text, 'name:' || coalesce(nullif(s.cashier_name, ''), 'Unknown')) as ckey) k
    left join (select sale_id, sum(quantity) as items, sum(coalesce(unit_cost, 0) * quantity) as cost
                 from sale_items group by sale_id) i on i.sale_id = s.id
   where s.store_id is not null
   group by s.store_id, k.day, k.ckey, coalesce(s.payment_method, 'cash');

  insert into sales_summary_products (store_id, month, cashier_key, product_name, qty, revenue, cost)
  select s.store_id,
         date_trunc('month', (s.created_at at time zone 'Asia/Manila')::date)::date,
         coalesce(s.cashier_id::text, 'name:' || coalesce(nullif(s.cashier_name, ''), 'Unknown')),
         i.name, sum(i.quantity), sum(i.line_total), sum(coalesce(i.unit_cost, 0) * i.quantity)
    from sales s join sale_items i on i.sale_id = s.id
   where s.store_id is not null
   group by 1, 2, 3, 4;
end $$;

-- Small status for the "Summary backup · up to date" label
create or replace function public.sales_summary_status(p_store uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.can_access_store(p_store) then null else
    jsonb_build_object(
      'first_day',    (select min(day) from sales_summary_daily where store_id = p_store),
      'last_day',     (select max(day) from sales_summary_daily where store_id = p_store),
      'days',         (select count(distinct day) from sales_summary_daily where store_id = p_store),
      'transactions', (select coalesce(sum(transactions), 0) from sales_summary_daily where store_id = p_store),
      'updated_at',   (select max(updated_at) from sales_summary_daily where store_id = p_store)
    ) end;
$$;
revoke all on function public.sales_summary_status(uuid) from public, anon;
grant execute on function public.sales_summary_status(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
