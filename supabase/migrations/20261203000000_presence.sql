-- ============================================================
-- Real online / last-seen presence
-- ============================================================
-- Chat used to print a hardcoded "online" for every direct chat.
--
-- The timestamp lives in its own table rather than on `profiles` because
-- `profiles` is readable by every signed-in user: a column there could only be
-- hidden in the UI. Here the ROW is protected by RLS, so when a user turns
-- sharing off, nobody can read their exact last-seen value through the API at
-- all. `get_user_presence()` is the only reader and it returns no timestamp when
-- sharing is off.

alter table public.profiles
  add column if not exists show_online_status boolean not null default true;

-- The self-update guard freezes every column it does not know about, so the new
-- preference has to be added to its allow-list or RLS would silently undo it.
create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array['full_name', 'phone', 'avatar_url', 'username', 'updated_at', 'show_online_status'];
  v_key text;
begin
  if auth.uid() is null or public.is_admin(auth.uid()) then
    return new;
  end if;

  for v_key in select jsonb_object_keys(v_old) loop
    if not (v_key = any(v_editable)) then
      v_new := jsonb_set(v_new, array[v_key], v_old -> v_key, true);
    end if;
  end loop;

  return jsonb_populate_record(null::public.profiles, v_new);
end;
$$;

create table if not exists public.user_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.user_presence enable row level security;
revoke all on public.user_presence from anon;
grant select, insert, update, delete on public.user_presence to authenticated;

drop policy if exists "presence readable only when shared" on public.user_presence;
create policy "presence readable only when shared"
  on public.user_presence for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = user_presence.user_id
        and p.show_online_status is not false
    )
  );

drop policy if exists "presence insert own" on public.user_presence;
create policy "presence insert own"
  on public.user_presence for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "presence update own" on public.user_presence;
create policy "presence update own"
  on public.user_presence for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Heartbeat: the server stamps the time, so a client cannot claim any value.
create or replace function public.touch_presence()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'unauthenticated');
  end if;

  insert into public.user_presence (user_id, last_seen_at)
  values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.touch_presence() from public;
grant execute on function public.touch_presence() to authenticated;

-- The only way to read someone's presence, and it obeys their toggle.
create or replace function public.get_user_presence(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shared boolean;
  v_seen timestamptz;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'unauthenticated');
  end if;

  select show_online_status into v_shared from public.profiles where id = p_user;
  if v_shared is null or v_shared is false then
    return jsonb_build_object('shared', false, 'last_seen_at', null);
  end if;

  select last_seen_at into v_seen from public.user_presence where user_id = p_user;
  return jsonb_build_object('shared', true, 'last_seen_at', v_seen);
end;
$$;

revoke all on function public.get_user_presence(uuid) from public;
grant execute on function public.get_user_presence(uuid) to authenticated;

-- The Settings toggle. Turning sharing off also forgets the stored timestamp.
create or replace function public.set_online_status(p_show boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'unauthenticated');
  end if;

  update public.profiles
    set show_online_status = coalesce(p_show, true),
        updated_at = now()
    where id = auth.uid();

  if coalesce(p_show, true) is false then
    delete from public.user_presence where user_id = auth.uid();
  end if;

  return jsonb_build_object('ok', true, 'show_online_status', coalesce(p_show, true));
end;
$$;

revoke all on function public.set_online_status(boolean) from public;
grant execute on function public.set_online_status(boolean) to authenticated;

-- Chat members read the roster through a security-definer RPC already; nothing
-- else needs access to this table.
comment on table public.user_presence is
  'Last-seen timestamps. RLS hides a row entirely while the owner has show_online_status = false.';
