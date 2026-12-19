-- =====================================================================
--  017 — Low-stock / out-of-stock notifications for store owners
--
--  When an item or ingredient drops to its low-stock warning number, or
--  runs out, every store owner gets an in-app notification (and a pop-up
--  card if the app is open). It fires only when stock CROSSES the line,
--  so each item alerts once, and again only after it was restocked above
--  its warning number.
--  Run once in Supabase → SQL Editor (after 016).
-- =====================================================================

create or replace function public._notify_low_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_type  text;
  v_title text;
  v_msg   text;
  v_store text;
begin
  if new.kind not in ('item', 'ingredient') or not new.is_active then return new; end if;

  if new.stock <= 0 and old.stock > 0 then
    v_type := 'out_of_stock';
  elsif new.stock <= new.low_stock_threshold and old.stock > new.low_stock_threshold then
    v_type := 'low_stock';
  else
    return new;
  end if;

  select name into v_store from stores where id = new.store_id;
  if v_type = 'out_of_stock' then
    v_title := 'Out of stock';
    v_msg := format('"%s" is out of stock at %s. Restock it soon.', new.name, coalesce(v_store, 'your store'));
  else
    v_title := 'Running low';
    v_msg := format('"%s" is running low at %s: only %s %s left.', new.name, coalesce(v_store, 'your store'), new.stock, new.unit);
  end if;

  -- one per owner; replaces an unread alert for the same item so it doesn't pile up
  delete from notifications
  where product_id = new.id and type in ('low_stock', 'out_of_stock') and not is_read;

  insert into notifications (recipient_id, actor_id, actor_name, type, title, message, product_id, store_id, data)
  select p.id, null, 'Inventory', v_type, v_title, v_msg, new.id, new.store_id,
         jsonb_build_object('stock', new.stock, 'threshold', new.low_stock_threshold, 'unit', new.unit, 'store', v_store)
  from profiles p
  where p.role = 'admin' and p.is_active;

  return new;
end $$;

drop trigger if exists notify_low_stock on public.products;
create trigger notify_low_stock after update of stock on public.products
  for each row execute function public._notify_low_stock();
