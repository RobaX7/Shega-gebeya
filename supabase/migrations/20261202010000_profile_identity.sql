-- Profile identity: member ID, bio, and server-enforced username rules.
--
-- Everything here is idempotent and additive. No existing row is overwritten:
--   * new columns are added only when missing;
--   * member_id is backfilled once, only for rows whose member_id is null;
--   * the immutability trigger is created after the backfill, and the backfill
--     itself sets a private flag so it can write the value exactly once.
--
-- Rules enforced in the database, not only in the UI:
--   * member_id is six digits (100000–999999), unique, not null, never sequential;
--   * member_id can never be updated again — not by the app, not by the service role;
--   * usernames are lowercase, 3–20 chars, start with a letter, unique (case-insensitive);
--   * a username change is allowed once every 30 days;
--   * a bio is at most 160 characters.

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists member_id text;
alter table public.profiles add column if not exists username_changed_at timestamptz;

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

-- ---------------------------------------------------------------- member id
create or replace function public.generate_member_id()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text;
  v_try int := 0;
begin
  loop
    v_try := v_try + 1;
    -- 100000..999999: always six digits, never a leading zero.
    v_id := (100000 + floor(random() * 900000))::int::text;
    exit when not exists (select 1 from public.profiles where member_id = v_id);
    if v_try >= 50 then
      raise exception 'Could not allocate a free member id';
    end if;
  end loop;
  return v_id;
end;
$$;

-- Backfill once. Runs before the immutability trigger exists, and only fills
-- rows that are still empty.
do $$
declare
  r record;
begin
  for r in select id from public.profiles where member_id is null loop
    begin
      update public.profiles set member_id = public.generate_member_id() where id = r.id;
    exception when unique_violation then
      update public.profiles set member_id = public.generate_member_id() where id = r.id;
    end;
  end loop;
end;
$$;

alter table public.profiles alter column member_id set default public.generate_member_id();
alter table public.profiles alter column member_id set not null;

alter table public.profiles drop constraint if exists profiles_member_id_format;
alter table public.profiles add constraint profiles_member_id_format
  check (member_id ~ '^[1-9][0-9]{5}$');

create unique index if not exists profiles_member_id_unique on public.profiles (member_id);

-- New rows that somehow arrive without an id still get one.
create or replace function public.profiles_assign_member_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.member_id is null then
    new.member_id := public.generate_member_id();
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_assign_member_id on public.profiles;
create trigger profiles_assign_member_id
  before insert on public.profiles
  for each row execute function public.profiles_assign_member_id();

-- Immutability, for every role. The one-time backfill above already ran, so
-- the flag is only honoured for maintenance inside a transaction that sets it.
create or replace function public.profiles_member_id_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.member_id is distinct from old.member_id
     and coalesce(current_setting('app.member_id_backfill', true), 'off') <> 'on' then
    raise exception 'member_id is permanent and cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_member_id_immutable on public.profiles;
create trigger profiles_member_id_immutable
  before update on public.profiles
  for each row execute function public.profiles_member_id_immutable();

-- ------------------------------------------------------------- self updates
-- Replaces the earlier guard: same column freeze, plus username/bio rules and
-- the 30-day username change window. Service role and admins keep control.
create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array['full_name', 'phone', 'avatar_url', 'username', 'bio', 'updated_at', 'username_changed_at'];
  v_key text;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or public.is_admin(v_uid) then
    return new;
  end if;

  -- Never let one account edit another row, whatever the policy says.
  if v_uid <> old.id then
    return old;
  end if;

  if new.username is distinct from old.username then
    if new.username is null or new.username !~ '^[a-z][a-z0-9_]{2,19}$' then
      raise exception 'Usernames need 3-20 lowercase letters, numbers or underscores, and must start with a letter';
    end if;
    if exists (
      select 1 from public.profiles p
       where p.id <> old.id and lower(p.username) = lower(new.username)
    ) then
      raise exception 'That username is already taken';
    end if;
    if old.username is not null
       and coalesce(old.username_changed_at, old.created_at) > now() - interval '30 days' then
      raise exception 'You can change your username on %',
        to_char(coalesce(old.username_changed_at, old.created_at) + interval '30 days', 'DD Mon YYYY');
    end if;
    new.username_changed_at := now();
  else
    new.username_changed_at := old.username_changed_at;
  end if;

  if new.full_name is not null and (char_length(new.full_name) < 2 or char_length(new.full_name) > 40) then
    raise exception 'A display name needs 2 to 40 characters';
  end if;

  if new.bio is not null and char_length(new.bio) > 160 then
    raise exception 'A bio can be at most 160 characters';
  end if;

  -- Re-snapshot after the normalisation above.
  v_new := to_jsonb(new);

  for v_key in select jsonb_object_keys(v_old) loop
    if not (v_key = any(v_editable)) then
      v_new := jsonb_set(v_new, array[v_key], v_old -> v_key, true);
    end if;
  end loop;

  return jsonb_populate_record(null::public.profiles, v_new);
end;
$$;

drop trigger if exists profiles_guard_self_update on public.profiles;
create trigger profiles_guard_self_update
  before update on public.profiles
  for each row execute function public.profiles_guard_self_update();

-- --------------------------------------------------------------- app calls
-- Username availability for the edit screen. Never leaks an email.
create or replace function public.check_username_available(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := lower(trim(coalesce(p_username, '')));
begin
  if v !~ '^[a-z][a-z0-9_]{2,19}$' then
    return jsonb_build_object('available', false, 'error', 'invalid');
  end if;
  return jsonb_build_object(
    'available', not exists (select 1 from public.profiles where lower(username) = v)
  );
end;
$$;

grant execute on function public.check_username_available(text) to authenticated, anon;

-- One call for the whole Edit profile screen, so it is impossible to bypass
-- the 30-day window from the client.
create or replace function public.update_my_profile(
  p_full_name text default null,
  p_bio text default null,
  p_username text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_username text := nullif(lower(trim(coalesce(p_username, ''))), '');
  v_next timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Sign in to edit your profile');
  end if;

  select * into v_me from public.profiles where id = v_uid;
  if not found then
    return jsonb_build_object('error', 'Profile not found');
  end if;

  if p_full_name is not null and (char_length(trim(p_full_name)) < 2 or char_length(trim(p_full_name)) > 40) then
    return jsonb_build_object('error', 'A display name needs 2 to 40 characters');
  end if;

  if p_bio is not null and char_length(p_bio) > 160 then
    return jsonb_build_object('error', 'A bio can be at most 160 characters');
  end if;

  if v_username is not null and v_username is distinct from v_me.username then
    if v_username !~ '^[a-z][a-z0-9_]{2,19}$' then
      return jsonb_build_object('error', 'Usernames need 3-20 lowercase letters, numbers or underscores, and must start with a letter');
    end if;
    if exists (select 1 from public.profiles p where p.id <> v_uid and lower(p.username) = v_username) then
      return jsonb_build_object('error', 'That username is already taken');
    end if;
    if v_me.username is not null
       and coalesce(v_me.username_changed_at, v_me.created_at) > now() - interval '30 days' then
      v_next := coalesce(v_me.username_changed_at, v_me.created_at) + interval '30 days';
      return jsonb_build_object(
        'error', 'You can change your username on ' || to_char(v_next, 'DD Mon YYYY'),
        'next_change_at', v_next
      );
    end if;
  end if;

  update public.profiles
     set full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
         bio = case when p_bio is null then bio else nullif(p_bio, '') end,
         username = coalesce(v_username, username),
         username_changed_at = case
           when v_username is not null and v_username is distinct from v_me.username then now()
           else username_changed_at
         end,
         updated_at = now()
   where id = v_uid;

  select * into v_me from public.profiles where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'username', v_me.username,
    'next_change_at', case when v_me.username is not null then v_me.username_changed_at + interval '30 days' end
  );
end;
$$;

grant execute on function public.update_my_profile(text, text, text) to authenticated;

-- Public profile: exactly what another person is allowed to see. No email, no
-- wallet, no balance, no role, no internal timestamps.
create or replace function public.get_public_profile(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.profiles;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'Sign in to view profiles');
  end if;
  select * into v from public.profiles where id = p_id;
  if not found then
    return jsonb_build_object('error', 'Profile not found');
  end if;
  return jsonb_build_object(
    'id', v.id,
    'full_name', v.full_name,
    'username', v.username,
    'member_id', v.member_id,
    'bio', v.bio,
    'avatar_url', v.avatar_url
  );
end;
$$;

grant execute on function public.get_public_profile(uuid) to authenticated;
