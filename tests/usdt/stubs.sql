-- Test-only furniture for the P2P USDT harness.
--
-- supabase/migrations/20261229100000_p2p_usdt.sql is loaded unchanged. Only the
-- surrounding Supabase pieces are replaced: auth.uid(), auth.role(),
-- is_admin(), profiles and notifications.

create schema if not exists auth;
create schema if not exists public;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select nullif(current_setting('test.role', true), '')
$$;

create table public.is_admin_map (user_id uuid primary key);
create or replace function public.is_admin(uid uuid) returns boolean
language sql stable as $$
  select exists (select 1 from public.is_admin_map where user_id = uid)
$$;

create table public.profiles (
  id uuid primary key,
  full_name text,
  username text,
  member_id text,
  balance numeric default 0
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  seller_id uuid not null
);

create table public.notifications (
  id bigserial primary key,
  user_id uuid,
  title text,
  body text,
  created_at timestamptz default now()
);

-- Same contract as the real resolver: @username, member id or uuid.
create or replace function public.resolve_transfer_recipient(p_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_row public.profiles;
begin
  select * into v_row from public.profiles
   where lower(coalesce(username, '')) = lower(replace(trim(p_input), '@', ''))
      or member_id = trim(p_input)
      or id::text = trim(p_input)
   limit 1;
  if v_row.id is null then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object('found', true, 'id', v_row.id, 'is_self', v_row.id = v_me);
end;
$$;
