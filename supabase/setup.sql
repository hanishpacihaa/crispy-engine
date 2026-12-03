-- =====================================================================
-- Coffee Make Cozy — database setup for Supabase
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run again: it updates things instead of duplicating them.
--
-- Security model
--  * Customers (not signed in) can only: place an order through
--    place_order(), track their own order with its number + last 4 phone
--    digits, attach a payment screenshot, and send feedback.
--  * Prices and totals are calculated here, from the products table,
--    so nobody can change a price in their browser.
--  * Only emails listed in public.staff (and signed in) can read orders,
--    feedback and payment proofs, or change an order's status.
-- =====================================================================

-- ---------- Staff allowlist ----------
create table if not exists public.staff (
  email text primary key check (email = lower(email)),
  name  text,
  added_at timestamptz not null default now()
);
alter table public.staff enable row level security;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

drop policy if exists "staff read staff" on public.staff;
create policy "staff read staff" on public.staff for select to authenticated using (public.is_staff());

-- ---------- Menu (prices used for totals) ----------
create table if not exists public.products (
  id text primary key, name text not null, price numeric(6,2) not null check (price >= 0), active boolean not null default true
);
create table if not exists public.addons (
  id text primary key, name text not null, price numeric(6,2) not null check (price >= 0), active boolean not null default true
);
create table if not exists public.delivery_modes (
  id text primary key, label text not null, fee numeric(6,2) not null check (fee >= 0)
);
insert into public.products (id, name, price) values
  ('buttercreme', 'Iced Buttercreme Latte', 6),
  ('caramel', 'Iced Caramel Latte', 7),
  ('spanish', 'Iced Spanish Latte', 7),
  ('honey-cinnamon', 'Iced Honey Cinnamon Latte', 10),
  ('dirty', 'Iced Dirty Latte', 10)
on conflict (id) do update set name = excluded.name, price = excluded.price;
insert into public.addons (id, name, price) values
  ('shot', 'Extra shot', 4), ('oat', 'Oat milk', 3), ('syrup', 'Syrup', 2)
on conflict (id) do update set name = excluded.name, price = excluded.price;
insert into public.delivery_modes (id, label, fee) values
  ('pickup', 'Pickup at Mahallah Zaid bin Harithah', 0),
  ('d1', 'Delivery around Mahallah Zaid bin Harithah', 1),
  ('d3', 'Delivery within 3 km', 3)
on conflict (id) do update set label = excluded.label, fee = excluded.fee;
alter table public.products enable row level security;
alter table public.addons enable row level security;
alter table public.delivery_modes enable row level security;
drop policy if exists "anyone reads products" on public.products;
create policy "anyone reads products" on public.products for select using (true);
drop policy if exists "anyone reads addons" on public.addons;
create policy "anyone reads addons" on public.addons for select using (true);
drop policy if exists "anyone reads modes" on public.delivery_modes;
create policy "anyone reads modes" on public.delivery_modes for select using (true);
drop policy if exists "staff edit products" on public.products;
create policy "staff edit products" on public.products for update to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff edit addons" on public.addons;
create policy "staff edit addons" on public.addons for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- ---------- Orders ----------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 80),
  phone text not null check (phone ~ '^60[0-9]{8,11}$'),
  items jsonb not null,
  drink_count int not null,
  free_drinks int not null default 0,
  mode text not null references public.delivery_modes(id),
  mode_label text not null,
  address text check (char_length(address) <= 200),
  pickup_time text check (char_length(pickup_time) <= 60),
  payment text not null check (payment in ('cash', 'duitnow')),
  subtotal numeric(8,2) not null,
  fee numeric(6,2) not null,
  total numeric(8,2) not null,
  notes text check (char_length(notes) <= 300),
  lang text not null default 'en' check (lang in ('en', 'ar')),
  status text not null default 'new' check (status in ('new', 'confirmed', 'ready', 'done', 'cancelled')),
  proof_path text,
  proof_uploaded_at timestamptz,
  staff_note text check (char_length(staff_note) <= 500),
  handled_by text
);
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_phone_idx on public.orders (phone);
alter table public.orders enable row level security;
-- No insert/select policy for customers: they go through the functions below.
drop policy if exists "staff read orders" on public.orders;
create policy "staff read orders" on public.orders for select to authenticated using (public.is_staff());
drop policy if exists "staff update orders" on public.orders;
create policy "staff update orders" on public.orders for update to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff delete orders" on public.orders;
create policy "staff delete orders" on public.orders for delete to authenticated using (public.is_staff());

create or replace function public.touch_order() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    new.handled_by := coalesce(lower(auth.jwt() ->> 'email'), new.handled_by);
  end if;
  return new;
end $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_order();

-- Malaysian phone numbers in one format: 60XXXXXXXXX
create or replace function public.norm_phone(p text) returns text language sql immutable as $$
  select case
    when regexp_replace(coalesce(p, ''), '\D', '', 'g') like '0%' then '6' || regexp_replace(p, '\D', '', 'g')
    else regexp_replace(coalesce(p, ''), '\D', '', 'g') end;
$$;

-- Customers place orders here. Prices, promo and fees are worked out on the server.
-- payload: { name, phone, mode, address, pickup_time, payment, notes, lang, proof_path,
--            items: [{ id, qty, addons: [addon ids] }] }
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
    select * into v_p from products where id = v_item ->> 'id' and active;
    if not found then raise exception 'A drink in your order is no longer available.'; end if;
    v_qty := greatest(1, least(20, coalesce((v_item ->> 'qty')::int, 1)));
    v_unit := v_p.price; v_names := '{}';
    for v_aid in select jsonb_array_elements_text(coalesce(v_item -> 'addons', '[]'::jsonb)) loop
      select * into v_a from addons where id = v_aid and active;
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

-- Customers check their order with its number + the last 4 digits of their phone.
create or replace function public.track_order(p_code text, p_last4 text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', code, 'status', status, 'created_at', created_at, 'updated_at', updated_at,
    'items', items, 'mode', mode, 'mode_label', mode_label, 'pickup_time', pickup_time, 'payment', payment,
    'subtotal', subtotal, 'fee', fee, 'total', total, 'has_proof', proof_path is not null)
  from orders
  where code = upper(trim(p_code)) and right(phone, 4) = right(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g'), 4)
    and char_length(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')) >= 4;
$$;

-- Customers attach a DuitNow receipt later (after uploading it to storage).
create or replace function public.attach_proof(p_code text, p_last4 text, p_path text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_path !~ '^proofs/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$' then raise exception 'Invalid file.'; end if;
  update orders set proof_path = p_path, proof_uploaded_at = now()
  where code = upper(trim(p_code)) and right(phone, 4) = right(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g'), 4)
    and status <> 'cancelled';
  return found;
end $$;

revoke all on function public.place_order(jsonb) from public;
revoke all on function public.track_order(text, text) from public;
revoke all on function public.attach_proof(text, text, text) from public;
grant execute on function public.place_order(jsonb) to anon, authenticated;
grant execute on function public.track_order(text, text) to anon, authenticated;
grant execute on function public.attach_proof(text, text, text) to anon, authenticated;

-- ---------- Feedback ----------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  type text not null check (type in ('compliment', 'suggestion', 'problem', 'other')),
  rating int check (rating between 1 and 5),
  message text not null check (char_length(message) between 1 and 2000),
  name text check (char_length(name) <= 80),
  contact text check (char_length(contact) <= 120),
  order_code text check (char_length(order_code) <= 12),
  lang text not null default 'en' check (lang in ('en', 'ar')),
  followed_up boolean not null default false
);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
alter table public.feedback enable row level security;
drop policy if exists "anyone sends feedback" on public.feedback;
create policy "anyone sends feedback" on public.feedback for insert to anon, authenticated with check (followed_up = false);
drop policy if exists "staff read feedback" on public.feedback;
create policy "staff read feedback" on public.feedback for select to authenticated using (public.is_staff());
drop policy if exists "staff update feedback" on public.feedback;
create policy "staff update feedback" on public.feedback for update to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff delete feedback" on public.feedback;
create policy "staff delete feedback" on public.feedback for delete to authenticated using (public.is_staff());
grant insert on public.feedback to anon, authenticated;
grant select, update, delete on public.feedback to authenticated;
grant select, update, delete on public.orders to authenticated;
grant select on public.products, public.addons, public.delivery_modes to anon, authenticated;
grant update on public.products, public.addons to authenticated;
grant select on public.staff to authenticated;

-- ---------- Payment proof photos (private) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "customers upload proofs" on storage.objects;
create policy "customers upload proofs" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'payment-proofs' and name ~ '^proofs/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$');
drop policy if exists "staff view proofs" on storage.objects;
create policy "staff view proofs" on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and public.is_staff());
drop policy if exists "staff delete proofs" on storage.objects;
create policy "staff delete proofs" on storage.objects for delete to authenticated
  using (bucket_id = 'payment-proofs' and public.is_staff());

-- ---------- Live updates for the staff dashboard ----------
do $$ begin
  begin alter publication supabase_realtime add table public.orders; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.feedback; exception when duplicate_object then null; end;
end $$;

-- ---------- Add your team ----------
-- Replace with the six real emails, then run just these lines again any time the team changes.
-- insert into public.staff (email, name) values
--   ('coffeemakecozy@gmail.com', 'CMC'),
--   ('friend1@example.com', 'Friend 1')
-- on conflict (email) do nothing;
