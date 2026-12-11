-- =====================================================================
-- Coffee Make Cozy — new-order alerts on staff phones
-- Run once in Supabase → SQL Editor (after notifications.sql). Safe to run again.
-- =====================================================================

create table if not exists public.staff_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
alter table public.staff_push_subscriptions enable row level security;   -- server-only
revoke all on public.staff_push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.staff_push_subscriptions to service_role;

-- Each phone gets alerts in its dashboard language (English or Arabic).
alter table public.staff_push_subscriptions add column if not exists lang text not null default 'en';
alter table public.staff_push_subscriptions drop constraint if exists staff_push_lang_check;
alter table public.staff_push_subscriptions add constraint staff_push_lang_check check (lang in ('en', 'ar'));

-- Remember which orders / feedback the team has already been alerted about.
alter table public.orders add column if not exists staff_alerted boolean not null default false;
alter table public.feedback add column if not exists staff_alerted boolean not null default false;
grant select, update on public.orders, public.feedback to service_role;

-- Staff turn alerts on/off for the phone they're using.
drop function if exists public.save_staff_push(jsonb);
create or replace function public.save_staff_push(p_sub jsonb, p_lang text default 'en') returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then return false; end if;
  insert into staff_push_subscriptions (email, endpoint, p256dh, auth, lang)
  values (lower(auth.jwt() ->> 'email'), p_sub ->> 'endpoint', p_sub #>> '{keys,p256dh}', p_sub #>> '{keys,auth}',
          case when p_lang = 'ar' then 'ar' else 'en' end)
  on conflict (endpoint) do update set email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
  return true;
end $$;
create or replace function public.remove_staff_push(p_endpoint text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then return false; end if;
  delete from staff_push_subscriptions where endpoint = p_endpoint;
  return true;
end $$;
revoke all on function public.save_staff_push(jsonb, text), public.remove_staff_push(text) from public;
grant execute on function public.save_staff_push(jsonb, text), public.remove_staff_push(text) to authenticated;

select 'Staff alerts ready (English + Arabic)' as status;
