-- =====================================================================
-- Coffee Make Cozy — phone notifications for order updates
-- Run once in Supabase → SQL Editor (after setup.sql). Safe to run again.
--
-- Customers who tap "Notify me" are saved here, linked to their order.
-- The notify-order Edge Function sends the alerts. Its keys are created
-- automatically and kept in push_config, which no website visitor can read.
-- =====================================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  order_code text not null references public.orders(code) on delete cascade,
  endpoint text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now(),
  unique (order_code, endpoint)
);
alter table public.push_subscriptions enable row level security;   -- no policies: only the server can read it

create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  subject text not null default 'mailto:coffeemakecozy@gmail.com',
  created_at timestamptz not null default now()
);
alter table public.push_config enable row level security;          -- no policies: private key never leaves the server

revoke all on public.push_subscriptions, public.push_config from anon, authenticated;
-- The notify-order function works as the server ("service_role"). Some projects don't grant this automatically.
grant select, insert, update, delete on public.push_subscriptions, public.push_config to service_role;
grant select on public.orders to service_role;

-- Customers save their phone for alerts. They must know the order number
-- and the last 4 digits of the phone used for the order.
create or replace function public.save_push_subscription(p_code text, p_last4 text, p_sub jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  select code into v_code from orders
  where code = upper(trim(p_code))
    and right(phone, 4) = right(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g'), 4)
    and char_length(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')) >= 4
    and status not in ('done', 'cancelled');
  if v_code is null then return false; end if;
  if (select count(*) from push_subscriptions where order_code = v_code) >= 5 then return true; end if;
  insert into push_subscriptions (order_code, endpoint, p256dh, auth)
  values (v_code, p_sub ->> 'endpoint', p_sub #>> '{keys,p256dh}', p_sub #>> '{keys,auth}')
  on conflict (order_code, endpoint) do nothing;
  return true;
end $$;
revoke all on function public.save_push_subscription(text, text, jsonb) from public;
grant execute on function public.save_push_subscription(text, text, jsonb) to anon, authenticated;

select 'Notifications ready' as status;
