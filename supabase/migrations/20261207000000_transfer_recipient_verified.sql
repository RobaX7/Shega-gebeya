-- ============================================================================
-- Tell the sender that the person they are paying is verified
-- ============================================================================
-- The transfer confirmation card shows who receives the money (name,
-- @username, Shega ID) but there was no verification state in the payload, so
-- a verified account looked exactly like an unverified one at the one moment
-- it matters most: right before money leaves the sender's wallet.
--
-- The rule is the same one the profile page, the chat header and the thread
-- already use (20261204030000): profiles.verified_at when the account has it,
-- otherwise the two official handles. It is inlined here instead of calling
-- public.profile_is_verified() so this migration does not depend on that
-- function existing on a database where the earlier file was not applied.
--
-- Only public fields are still returned — no email, no wallet, no role.
create or replace function public.resolve_transfer_recipient(p_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_raw text := btrim(coalesce(p_input, ''));
  v_clean text;
  v_row public.profiles;
  v_deleted boolean := false;
  v_verified boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('found', false, 'error', 'Please sign in');
  end if;
  if v_raw = '' then
    return jsonb_build_object('found', false, 'error', 'Enter a username, email or Shega ID');
  end if;

  v_clean := lower(ltrim(v_raw, '@'));

  if v_clean ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_row from public.profiles where id = v_clean::uuid;
  elsif position('@' in v_clean) > 0 then
    select * into v_row from public.profiles where lower(email) = v_clean;
  elsif v_clean ~ '^[0-9]{6}$' then
    select * into v_row from public.profiles where member_id = v_clean;
  else
    select * into v_row from public.profiles where lower(username) = v_clean;
    if v_row.id is null and v_clean ~ '^[0-9]{6}$' then
      select * into v_row from public.profiles where member_id = v_clean;
    end if;
  end if;

  if v_row.id is null then
    return jsonb_build_object(
      'found', false,
      'error', 'No Shega account matches that username, email or ID'
    );
  end if;

  v_deleted := (to_jsonb(v_row) ? 'deleted_at') and (to_jsonb(v_row) ->> 'deleted_at') is not null;

  if v_deleted or coalesce(v_row.is_disabled, false) then
    return jsonb_build_object(
      'found', false,
      'error', 'That account cannot receive money right now'
    );
  end if;

  v_verified :=
    ((to_jsonb(v_row) ? 'verified_at') and (to_jsonb(v_row) ->> 'verified_at') is not null)
    or lower(coalesce(v_row.username, '')) in ('shega', 'robel');

  return jsonb_build_object(
    'found', true,
    'id', v_row.id,
    'full_name', v_row.full_name,
    'username', v_row.username,
    'member_id', v_row.member_id,
    'avatar_url', v_row.avatar_url,
    'is_verified', v_verified,
    'is_self', v_row.id = v_uid
  );
end;
$$;

revoke all on function public.resolve_transfer_recipient(text) from public;
revoke all on function public.resolve_transfer_recipient(text) from anon;
grant execute on function public.resolve_transfer_recipient(text) to authenticated;
