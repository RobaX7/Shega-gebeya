-- Appearance is light or dark only. Any old value (including a formerly saved
-- follow-the-phone value) is reset to light once, then the user's explicit pick
-- is stored from then on.
alter table public.profiles
  add column if not exists theme text;

update public.profiles
   set theme = 'light'
 where theme is null
    or theme not in ('light', 'dark');

alter table public.profiles
  alter column theme set default 'light';

alter table public.profiles
  alter column theme set not null;

alter table public.profiles
  drop constraint if exists profiles_theme_values;
alter table public.profiles
  add constraint profiles_theme_values check (theme in ('light', 'dark'));

-- Keep the self-update guard from silently restoring the old theme value.
create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array[
    'full_name', 'phone', 'avatar_url', 'username', 'updated_at',
    'show_online_status', 'theme'
  ];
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

comment on column public.profiles.theme is
  'Appearance preference: light or dark only. Light is the default.';
