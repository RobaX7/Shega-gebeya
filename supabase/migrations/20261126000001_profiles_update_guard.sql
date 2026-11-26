-- Stop a signed-in user from escalating their own profile.
--
-- The baseline policy (profiles_self_update) allows `update ... using (auth.uid() = id)`
-- with no column restriction, so any authenticated user could set role = 'admin'
-- or raise their own balance. RLS cannot compare old/new values, so this trigger
-- freezes every column except the ones a user may legitimately edit.
-- Works regardless of which optional columns (withdrawable_balance, locked_balance,
-- username, ...) exist on the live table, because it is driven by the row's JSON shape.

create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array['full_name', 'phone', 'avatar_url', 'username', 'updated_at'];
  v_key text;
begin
  -- service role (no auth.uid()) and admins keep full control.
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

drop trigger if exists profiles_guard_self_update on public.profiles;
create trigger profiles_guard_self_update
  before update on public.profiles
  for each row execute function public.profiles_guard_self_update();
