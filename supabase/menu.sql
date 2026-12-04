-- =====================================================================
-- Coffee Make Cozy — menu manager (run once, after setup.sql)
-- Lets the staff dashboard edit drinks, prices, photos and add-ons.
-- Safe to run again.
-- =====================================================================

-- ---------- More details on each drink ----------
alter table public.products add column if not exists description_en text check (char_length(description_en) <= 300);
alter table public.products add column if not exists description_ar text check (char_length(description_ar) <= 300);
alter table public.products add column if not exists image_url text check (char_length(image_url) <= 500);
alter table public.products add column if not exists signature boolean not null default false;
alter table public.products add column if not exists sold_out boolean not null default false;
alter table public.products add column if not exists sort int not null default 100;
alter table public.products add column if not exists updated_at timestamptz not null default now();
alter table public.addons add column if not exists name_ar text check (char_length(name_ar) <= 60);
alter table public.addons add column if not exists sold_out boolean not null default false;
alter table public.addons add column if not exists sort int not null default 100;
do $$ begin
  alter table public.products add constraint products_id_format check (id ~ '^[a-z0-9-]{2,40}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.products add constraint products_name_len check (char_length(name) between 2 and 60);
exception when duplicate_object then null; end $$;

-- Fill in today's menu (only where empty, so your edits are never overwritten)
update public.products p set
  description_en = coalesce(p.description_en, v.en), description_ar = coalesce(p.description_ar, v.ar),
  image_url = coalesce(p.image_url, v.img), signature = p.signature or v.sig, sort = case when p.sort = 100 then v.sort else p.sort end
from (values
  ('buttercreme', 'Creamy and buttery with a gentle touch of espresso. Smooth, not bitter, so even non-coffee lovers enjoy it.', 'كريمي بنكهة الزبدة مع لمسة خفيفة من الإسبريسو. ناعمٌ وغير مُرّ، يحبّه حتى من لا يشربون القهوة عادةً.', 'assets/img/buttercreme-cup.jpg', true, 10),
  ('caramel', 'Espresso, milk and rich caramel over ice.', 'إسبريسو وحليب وكراميل غني فوق الثلج.', 'assets/img/caramel-latte.jpg', false, 20),
  ('spanish', 'Espresso with sweetened condensed milk. Sweet and smooth.', 'إسبريسو مع الحليب المكثّف المحلّى. حلوٌ وناعم.', 'assets/img/spanish-latte.jpg', false, 30),
  ('honey-cinnamon', 'A honey drizzle and a dusting of cinnamon on soft foam.', 'رشّة من العسل وقليل من القرفة فوق رغوة ناعمة.', 'assets/img/honey-cinnamon-latte.jpg', false, 40),
  ('dirty', 'A hot espresso shot poured over cold milk. Bold and layered.', 'جرعة إسبريسو ساخنة تُسكب فوق حليب بارد. نكهة قوية وطبقات واضحة.', 'assets/img/dirty-latte.jpg', false, 50)
) as v(id, en, ar, img, sig, sort)
where p.id = v.id;
update public.addons a set name_ar = coalesce(a.name_ar, v.ar), sort = case when a.sort = 100 then v.sort else a.sort end
from (values ('shot', 'جرعة إسبريسو إضافية', 10), ('oat', 'حليب الشوفان', 20), ('syrup', 'شراب منكّه', 30)) as v(id, ar, sort)
where a.id = v.id;

-- ---------- Staff can add and remove drinks / add-ons ----------
drop policy if exists "staff add products" on public.products;
create policy "staff add products" on public.products for insert to authenticated with check (public.is_staff());
drop policy if exists "staff delete products" on public.products;
create policy "staff delete products" on public.products for delete to authenticated using (public.is_staff());
drop policy if exists "staff add addons" on public.addons;
create policy "staff add addons" on public.addons for insert to authenticated with check (public.is_staff());
drop policy if exists "staff delete addons" on public.addons;
create policy "staff delete addons" on public.addons for delete to authenticated using (public.is_staff());
grant insert, update, delete on public.products, public.addons to authenticated;

-- ---------- Orders refuse sold-out drinks ----------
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


-- ---------- Drink photos (public, so the menu can show them) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "staff upload menu images" on storage.objects;
create policy "staff upload menu images" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and public.is_staff());
drop policy if exists "staff change menu images" on storage.objects;
create policy "staff change menu images" on storage.objects for update to authenticated
  using (bucket_id = 'menu-images' and public.is_staff());
drop policy if exists "staff delete menu images" on storage.objects;
create policy "staff delete menu images" on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and public.is_staff());

select id, name, price, sold_out, sort from public.products order by sort;
