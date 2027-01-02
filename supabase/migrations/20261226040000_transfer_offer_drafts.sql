-- ============================================================================
-- Offer drafts for the chat composer (web + Android).
--
-- The bug: "Verify with Telegram" opens the Telegram app. Coming back, the
-- composer was empty — every field lived only in React state, and Android
-- often recreates the webview (or the page reloads), so the form and the code
-- panel were gone. Nothing was ever stored on the server.
--
-- Now the composer writes one draft row per conversation on the server as soon
-- as verification starts (and on every later edit). The row keeps all fields:
-- side, product type, link, title, price, note, delivery days, linked product
-- and counter-offer parent. Leaving the page, switching apps, closing the app
-- or losing the network never deletes it. Only the person's own Cancel removes
-- a draft; sending the offer removes it too, because it became the offer.
--
-- Rules kept:
--   * one draft per person and conversation (so no duplicate drafts);
--   * codes still live 10 minutes, are single use, and are attached to the
--     draft so the UI can find them again after a reload;
--   * an expired or failed code keeps the draft; a new code can be made;
--   * the other side sees nothing: the table has RLS on, no policy, and is
--     revoked from anon/authenticated. All access is through the functions
--     below, which check auth.uid().
-- ============================================================================

-- 1. The draft table -----------------------------------------------------------
create table if not exists public.transfer_offer_drafts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  side            text not null default 'selling' check (side in ('selling', 'buying')),
  asset_type      text not null,
  asset_ref       text not null,
  asset_ref_norm  text not null,
  title           text,
  amount          numeric,
  note            text,
  delivery_days   int,
  product_id      uuid,
  counter_of      uuid,
  verify_code_id  uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- One draft per person per conversation: a second save updates the first.
create unique index if not exists transfer_offer_drafts_one_idx
  on public.transfer_offer_drafts (user_id, conversation_id);

alter table public.transfer_offer_drafts enable row level security;
-- No policy at all: only the functions below touch this table.
revoke all on table public.transfer_offer_drafts from public, anon, authenticated;

-- Codes point back at the draft that made them.
alter table public.transfer_verify_codes
  add column if not exists draft_id uuid
  references public.transfer_offer_drafts(id) on delete set null;

create index if not exists transfer_verify_codes_draft_idx
  on public.transfer_verify_codes (draft_id);

-- 2. Save (or update) my draft ------------------------------------------------
create or replace function public.transfer_draft_save(
  p_conversation  uuid,
  p_side          text,
  p_asset_type    text,
  p_asset_ref     text,
  p_title         text default null,
  p_amount        numeric default null,
  p_note          text default null,
  p_delivery_days int default null,
  p_product_id    uuid default null,
  p_counter_of    uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_side text := case when p_side = 'buying' then 'buying' else 'selling' end;
  v_id   uuid;
  v_ref  text := trim(coalesce(p_asset_ref, ''));
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if p_conversation is null then
    return json_build_object('error', 'Missing chat');
  end if;
  perform 1 from public.conversations c
   where c.id = p_conversation and (c.buyer_id = v_uid or c.seller_id = v_uid);
  if not found then
    return json_build_object('error', 'This is not your chat');
  end if;
  if length(v_ref) < 1 then
    return json_build_object('error', 'Add the link first');
  end if;
  if p_amount is not null and p_amount < 0 then
    return json_build_object('error', 'The price cannot be negative');
  end if;

  insert into public.transfer_offer_drafts
    (user_id, conversation_id, side, asset_type, asset_ref, asset_ref_norm,
     title, amount, note, delivery_days, product_id, counter_of, updated_at)
  values
    (v_uid, p_conversation, v_side, lower(trim(coalesce(p_asset_type, 'other'))),
     v_ref, public.transfer_ref_norm(v_ref),
     nullif(left(trim(coalesce(p_title, '')), 120), ''),
     p_amount,
     nullif(left(trim(coalesce(p_note, '')), 600), ''),
     case when p_delivery_days is null or p_delivery_days < 0 then null else p_delivery_days end,
     p_product_id, p_counter_of, now())
  on conflict (user_id, conversation_id) do update
    set side           = excluded.side,
        asset_type     = excluded.asset_type,
        asset_ref      = excluded.asset_ref,
        asset_ref_norm = excluded.asset_ref_norm,
        title          = excluded.title,
        amount         = excluded.amount,
        note           = excluded.note,
        delivery_days  = excluded.delivery_days,
        product_id     = excluded.product_id,
        counter_of     = excluded.counter_of,
        updated_at     = now()
  returning id into v_id;

  return json_build_object('success', true, 'id', v_id);
end;
$$;

revoke all on function public.transfer_draft_save(uuid, text, text, text, text, numeric, text, int, uuid, uuid) from public, anon;
grant execute on function public.transfer_draft_save(uuid, text, text, text, text, numeric, text, int, uuid, uuid) to authenticated;

-- 3. Read my draft in a chat --------------------------------------------------
-- Returns null when there is no draft. The code (my own, single use) comes
-- back here so the panel looks the same after a reload.
create or replace function public.transfer_draft_get(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_d        public.transfer_offer_drafts;
  v_c        public.transfer_verify_codes;
  v_verified boolean := false;
begin
  if v_uid is null or p_conversation is null then
    return null;
  end if;
  select * into v_d
    from public.transfer_offer_drafts
   where user_id = v_uid and conversation_id = p_conversation
   order by updated_at desc limit 1;
  if v_d.id is null then
    return null;
  end if;

  if v_d.verify_code_id is not null then
    select * into v_c from public.transfer_verify_codes where id = v_d.verify_code_id;
    if v_c.id is not null and v_c.status in ('pending', 'opened') and v_c.expires_at < now() then
      update public.transfer_verify_codes
         set status = 'expired', reason = 'expired'
       where id = v_c.id;
      v_c.status := 'expired';
    end if;
  end if;

  select exists (
    select 1 from public.transfer_prechecks pc
     where pc.user_id = v_uid
       and pc.asset_type = v_d.asset_type
       and pc.asset_ref = v_d.asset_ref_norm
       and pc.passed
       and pc.checked_at > now() - interval '2 hours'
  ) into v_verified;

  return json_build_object(
    'id', v_d.id,
    'conversation_id', v_d.conversation_id,
    'side', v_d.side,
    'asset_type', v_d.asset_type,
    'asset_ref', v_d.asset_ref,
    'title', v_d.title,
    'amount', v_d.amount,
    'note', v_d.note,
    'delivery_days', v_d.delivery_days,
    'product_id', v_d.product_id,
    'counter_of', v_d.counter_of,
    'verified', v_verified,
    'verify_code_id', v_d.verify_code_id,
    'code', v_c.code,
    'expires_at', v_c.expires_at,
    'chat_title', coalesce(v_c.chat_title, v_c.asset_ref),
    'verification', v_c.status,
    'updated_at', v_d.updated_at
  );
end;
$$;

revoke all on function public.transfer_draft_get(uuid) from public, anon;
grant execute on function public.transfer_draft_get(uuid) to authenticated;

-- 4. Cancel my draft (the only delete a person can do) -----------------------
create or replace function public.transfer_draft_cancel(p_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  update public.transfer_verify_codes
     set status = 'expired', reason = 'draft cancelled'
   where draft_id = p_id and user_id = v_uid and status in ('pending', 'opened');
  delete from public.transfer_offer_drafts where id = p_id and user_id = v_uid;
  if not found then
    return json_build_object('success', true, 'removed', 0);
  end if;
  return json_build_object('success', true, 'removed', 1);
end;
$$;

revoke all on function public.transfer_draft_cancel(uuid) from public, anon;
grant execute on function public.transfer_draft_cancel(uuid) to authenticated;

-- 5. Attach a code to a draft (server only, from transfer-verify) -------------
create or replace function public.transfer_draft_attach_code(p_draft uuid, p_code uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.transfer_offer_drafts
     set verify_code_id = p_code, updated_at = now()
   where id = p_draft;
  update public.transfer_verify_codes
     set draft_id = p_draft
   where id = p_code;
  return json_build_object('success', true);
end;
$$;

revoke all on function public.transfer_draft_attach_code(uuid, uuid) from public, anon, authenticated;

-- 6. Sending the offer turns the draft into the offer ------------------------
-- The trigger removes only the matching draft of the person who sent it.
create or replace function public.transfer_draft_sent()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  delete from public.transfer_offer_drafts d
   where d.user_id = new.created_by
     and d.conversation_id = new.conversation_id
     and d.asset_type = new.asset_type
     and d.asset_ref_norm = public.transfer_ref_norm(new.asset_ref);
  return new;
end;
$$;

drop trigger if exists transfer_offer_draft_sent on public.transfer_offers;
create trigger transfer_offer_draft_sent
  after insert on public.transfer_offers
  for each row execute function public.transfer_draft_sent();

revoke all on function public.transfer_draft_sent() from public, anon, authenticated;
