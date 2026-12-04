-- =====================================================================
-- Coffee Make Cozy — orders only during opening hours
-- Run once in Supabase → SQL Editor (after menu.sql). Safe to run again.
-- While closed, customers can only place orders for later (scheduled from 5pm).
-- To change the hours later, run for example:
--   update public.shop_settings set open_time = '17:00', last_order_time = '00:45';
-- (and tell Claude, so the website's hours text matches)
-- =====================================================================

create table if not exists public.shop_settings (
  id int primary key default 1 check (id = 1),
  open_time time not null default '17:00',
  last_order_time time not null default '00:45',
  timezone text not null default 'Asia/Kuala_Lumpur'
);
insert into public.shop_settings (id) values (1) on conflict (id) do nothing;
alter table public.shop_settings enable row level security;
drop policy if exists "anyone reads settings" on public.shop_settings;
create policy "anyone reads settings" on public.shop_settings for select using (true);
drop policy if exists "staff edit settings" on public.shop_settings;
create policy "staff edit settings" on public.shop_settings for update to authenticated using (public.is_staff()) with check (public.is_staff());
grant select on public.shop_settings to anon, authenticated, service_role;
grant update on public.shop_settings to authenticated;

-- Is the shop taking orders right now? Handles hours that run past midnight.
create or replace function public.ordering_open() returns boolean
language sql stable security definer set search_path = public as $$
  select case when s.open_time <= s.last_order_time
              then (now() at time zone s.timezone)::time between s.open_time and s.last_order_time
              else (now() at time zone s.timezone)::time >= s.open_time or (now() at time zone s.timezone)::time <= s.last_order_time end
  from public.shop_settings s where s.id = 1;
$$;
grant execute on function public.ordering_open() to anon, authenticated;

-- Orders: same as before, plus the opening-hours check.
create or replace function public.place_order(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_item jsonb; v_p products%rowtype; v_a addons%rowtype; v_aid text;
  v_qty int; v_unit numeric; v_count int := 0; v_sub numeric := 0;
  v_names text[]; v_mode delivery_modes%rowtype; v_free int; v_code text;
  v_phone text := norm_phone(payload ->> 'phone');
  v_proof text := nullif(payload ->> 'proof_path', '');
  v_free_name text;
begin
  -- While closed, only orders for later (scheduled from opening time) are accepted.
  if not public.ordering_open() and coalesce(payload ->> 'scheduled', '') <> 'true' then
    raise exception 'We are closed now. Please choose a time for later.';
  end if;
  if jsonb_typeof(payload -> 'items') <> 'array' or jsonb_array_length(payload -> 'items') = 0 then
    raise exception 'Your order is empty.';
  end if;
  if jsonb_array_length(payload -> 'items') > 30 then raise exception 'Too many lines in one order.'; end if;
  if char_length(trim(coalesce(payload ->> 'name', ''))) < 1 then raise exception 'Enter your name.'; end if;
  if v_phone !~ '^60[0-9]{8,11}$' then raise exception 'Enter a valid Malaysian phone number.'; end if;
  select * into v_mode from delivery_modes where id = payload ->> 'mode';
  if not found then raise exception 'Choose pickup or delivery.'; end if;
  if v_mode.id <> 'pickup' and char_length(trim(coalesce(payload ->> 'address', ''))) < 3 then
    raise exception 'Enter your delivery address.';
  end if;

  for v_item in select * from jsonb_array_elements(payload -> 'items') loop
    select * into v_p from products where id = v_item ->> 'id' and active and not sold_out;
    if not found then raise exception 'A drink in your order is no longer available.'; end if;
    v_qty := greatest(1, least(20, coalesce((v_item ->> 'qty')::int, 1)));
    v_unit := v_p.price; v_names := '{}';
    for v_aid in select jsonb_array_elements_text(coalesce(v_item -> 'addons', '[]'::jsonb)) loop
      select * into v_a from addons where id = v_aid and active and not sold_out;
      if found and not (v_a.name = any(v_names)) then v_unit := v_unit + v_a.price; v_names := v_names || v_a.name; end if;
    end loop;
    v_items := v_items || jsonb_build_object('id', v_p.id, 'name', v_p.name, 'qty', v_qty, 'addons', to_jsonb(v_names), 'unit', v_unit, 'line_total', v_unit * v_qty);
    v_count := v_count + v_qty; v_sub := v_sub + v_unit * v_qty;
  end loop;
  if v_count > 60 then raise exception 'For orders over 60 drinks, please message us on WhatsApp.'; end if;

  v_free := v_count / 3;   -- Buy 3, get 1 Iced Buttercreme Latte free
  select name into v_free_name from products where id = 'buttercreme';

  if v_proof is not null and v_proof !~ '^proofs/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$' then v_proof := null; end if;

  loop
    v_code := 'CMC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from orders where code = v_code);
  end loop;

  insert into orders (code, name, phone, items, drink_count, free_drinks, mode, mode_label, address, pickup_time,
                      payment, subtotal, fee, total, notes, lang, proof_path, proof_uploaded_at)
  values (v_code, left(trim(payload ->> 'name'), 80), v_phone,
          v_items || case when v_free > 0 then jsonb_build_array(jsonb_build_object('id', 'buttercreme', 'name', v_free_name, 'qty', v_free, 'addons', '[]'::jsonb, 'unit', 0, 'line_total', 0, 'free', true)) else '[]'::jsonb end,
          v_count, v_free, v_mode.id, v_mode.label,
          case when v_mode.id = 'pickup' then null else left(trim(payload ->> 'address'), 200) end,
          left(payload ->> 'pickup_time', 60),
          case when payload ->> 'payment' = 'duitnow' then 'duitnow' else 'cash' end,
          v_sub, v_mode.fee, v_sub + v_mode.fee, nullif(left(trim(coalesce(payload ->> 'notes', '')), 300), ''),
          case when payload ->> 'lang' = 'ar' then 'ar' else 'en' end,
          v_proof, case when v_proof is null then null else now() end);

  return jsonb_build_object('code', v_code, 'total', v_sub + v_mode.fee, 'free', v_free);
end $$;


select ordering_open() as taking_orders_now, open_time, last_order_time from public.shop_settings;
