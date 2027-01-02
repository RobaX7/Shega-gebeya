-- ============================================================================
-- Verified Transfer escrow — inside the existing private-chat offer flow.
--
-- The money machinery is NOT replaced. A verified transfer is a normal
-- public.deals row (so escrow, ledger, wallet and disputes keep working) plus
-- one public.transfer_offers row that records what is being transferred, how
-- ownership is proven, and whether the hand-over was verified server-side.
--
-- Rules enforced here, not in the client:
--   * the seller's ownership must be verified BEFORE the offer can be paid
--     (trigger on deals: pending -> paid);
--   * escrow can only be released when the transfer check passed
--     (trigger on deals: -> released);
--   * no duplicate payout: the escrow_ledger unique indexes still apply;
--   * every state change writes an audit row;
--   * timeouts: ownership window, transfer window, review window;
--   * after the review window with no dispute the seller is paid;
--   * an unproven transfer is held for an admin, never auto-refunded.
--
-- Checks themselves run in the `transfer-verify` edge function only. Nothing
-- in this file trusts a browser claim.
-- ============================================================================

-- 1. Settings -----------------------------------------------------------------
create table if not exists public.transfer_settings (
  id                    boolean primary key default true check (id),
  ownership_hours       int not null default 24,
  transfer_hours        int not null default 72,
  review_hours          int not null default 24,
  high_risk_review_hours int not null default 120,
  high_risk_hold_days   int not null default 7,
  updated_at            timestamptz not null default now()
);

insert into public.transfer_settings (id) values (true) on conflict (id) do nothing;

alter table public.transfer_settings enable row level security;
revoke all on table public.transfer_settings from public;

-- 2. Transfer offers ----------------------------------------------------------
create table if not exists public.transfer_offers (
  id                    uuid primary key default gen_random_uuid(),
  deal_id               uuid not null unique references public.deals(id) on delete cascade,
  conversation_id       uuid,
  created_by            uuid,
  seller_user           uuid,
  buyer_user            uuid,

  -- what is being transferred
  asset_type            text not null,
  asset_label           text,          -- free text when asset_type = 'other'
  asset_ref             text not null, -- link, @username, repo or domain
  proof_note            text,          -- how the seller shows ownership
  proof_url             text,          -- screenshot / document key or URL

  -- how it is verified, and how risky the platform is
  method                text not null,
  risk                  text not null default 'standard' check (risk in ('standard', 'high')),
  status                text not null default 'ownership_pending',

  -- linked identities (filled by the edge function, never by the client)
  seller_telegram_id    bigint,
  buyer_telegram_id     bigint,
  seller_discord_id     text,
  buyer_discord_id      text,
  seller_github         text,
  buyer_github          text,

  ownership_deadline    timestamptz,
  transfer_deadline     timestamptz,
  review_deadline       timestamptz,
  ownership_verified_at timestamptz,
  transfer_verified_at  timestamptz,
  review_started_at     timestamptz,

  last_check            jsonb,
  last_check_at         timestamptz,
  risk_ack_seller       boolean not null default false,
  risk_ack_buyer        boolean not null default false,
  admin_note            text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists transfer_offers_status_idx on public.transfer_offers (status);
create index if not exists transfer_offers_deal_idx on public.transfer_offers (deal_id);

-- 3. Audit log (append only) --------------------------------------------------
create table if not exists public.transfer_audit (
  id          bigserial primary key,
  deal_id     uuid not null,
  actor_id    uuid,
  actor_role  text,
  action      text not null,
  detail      jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists transfer_audit_deal_idx on public.transfer_audit (deal_id, created_at);

-- 4. Linked platform identities ----------------------------------------------
-- One external account per provider per person. Rows are written only by the
-- transfer-verify function with the service role, after the server checked the
-- proof (Telegram login hash, OAuth identity, DNS token).
create table if not exists public.transfer_identity_links (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  provider     text not null check (provider in ('telegram', 'discord', 'github', 'google')),
  external_id  text not null,
  display_name text,
  verified_at  timestamptz not null default now(),
  unique (provider, user_id),
  unique (provider, external_id)
);

-- 5. Secrets: bot tokens submitted by buyers. No client policy at all. --------
create table if not exists public.transfer_secrets (
  id           uuid primary key default gen_random_uuid(),
  deal_id      uuid not null unique,
  kind         text not null,
  ciphertext   text not null,
  created_at   timestamptz not null default now()
);

-- 6. USDT payments (feature flagged OFF until NBE authorises it) --------------
create table if not exists public.usdt_payments (
  id             uuid primary key default gen_random_uuid(),
  deal_id        uuid not null,
  network        text not null check (network in ('trc20', 'bep20')),
  to_address     text not null,
  amount_usdt    numeric not null,
  txid           text not null unique,
  confirmations  int,
  status         text not null default 'pending',
  checked_at     timestamptz,
  check_detail   jsonb,
  created_at     timestamptz not null default now()
);

insert into public.feature_flags (key, enabled)
values ('usdt_escrow_enabled', false)
on conflict (key) do nothing;

-- The flag is server owned. Clients may read whether it is on, nothing more.
create or replace function public.usdt_escrow_enabled()
returns boolean
language sql
security definer
set search_path to 'public'
as $$
  select coalesce(
    (select enabled from public.feature_flags where key = 'usdt_escrow_enabled'),
    false
  );
$$;

revoke all on function public.usdt_escrow_enabled() from public;
grant execute on function public.usdt_escrow_enabled() to authenticated, anon;

-- 7. RLS ----------------------------------------------------------------------
alter table public.transfer_offers enable row level security;
alter table public.transfer_audit enable row level security;
alter table public.transfer_identity_links enable row level security;
alter table public.transfer_secrets enable row level security;
alter table public.usdt_payments enable row level security;

drop policy if exists transfer_offers_read on public.transfer_offers;
create policy transfer_offers_read on public.transfer_offers
  for select using (
    public.is_admin(auth.uid())
    or exists (
      select 1 from public.deals d
       where d.id = transfer_offers.deal_id
         and (d.buyer_id = auth.uid() or d.seller_id = auth.uid())
    )
  );

drop policy if exists transfer_audit_read on public.transfer_audit;
create policy transfer_audit_read on public.transfer_audit
  for select using (
    public.is_admin(auth.uid())
    or exists (
      select 1 from public.deals d
       where d.id = transfer_audit.deal_id
         and (d.buyer_id = auth.uid() or d.seller_id = auth.uid())
    )
  );

drop policy if exists transfer_links_read on public.transfer_identity_links;
create policy transfer_links_read on public.transfer_identity_links
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

drop policy if exists usdt_read on public.usdt_payments;
create policy usdt_read on public.usdt_payments
  for select using (
    public.is_admin(auth.uid())
    or exists (
      select 1 from public.deals d
       where d.id = usdt_payments.deal_id
         and (d.buyer_id = auth.uid() or d.seller_id = auth.uid())
    )
  );

grant select on public.transfer_offers to authenticated;
grant select on public.transfer_audit to authenticated;
grant select on public.transfer_identity_links to authenticated;
grant select on public.usdt_payments to authenticated;

-- 8. Audit every status change on a transfer --------------------------------
create or replace function public.transfer_log_status()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.transfer_audit (deal_id, actor_id, action, detail)
    values (new.deal_id, auth.uid(), 'created',
            jsonb_build_object('asset_type', new.asset_type,
                               'asset_ref', new.asset_ref,
                               'risk', new.risk,
                               'method', new.method));
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.transfer_audit (deal_id, actor_id, action, detail)
    values (new.deal_id, auth.uid(), 'status:' || new.status,
            jsonb_build_object('from', old.status, 'to', new.status,
                               'check', new.last_check));
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_log_status on public.transfer_offers;
create trigger transfer_log_status
  after insert or update on public.transfer_offers
  for each row execute function public.transfer_log_status();

-- 9. Asset catalogue (server copy of the dropdown) ---------------------------
create or replace function public.transfer_asset_rules(p_asset text)
returns json
language sql
immutable
as $$
  select case p_asset
    when 'telegram_channel' then json_build_object('method','telegram_channel','risk','standard')
    when 'telegram_group'   then json_build_object('method','telegram_group','risk','standard')
    when 'telegram_bot'     then json_build_object('method','telegram_bot','risk','standard')
    when 'discord'          then json_build_object('method','discord','risk','standard')
    when 'github'           then json_build_object('method','github','risk','standard')
    when 'domain'           then json_build_object('method','domain','risk','standard')
    when 'youtube'          then json_build_object('method','youtube','risk','standard')
    when 'tiktok'           then json_build_object('method','manual','risk','high')
    when 'instagram'        then json_build_object('method','manual','risk','high')
    when 'game_account'     then json_build_object('method','manual','risk','high')
    when 'other'            then json_build_object('method','manual','risk','high')
    else null
  end;
$$;

-- 10. Create a verified-transfer offer --------------------------------------
-- Reuses create_deal_offer() so payer/payee, counter-offers, expiry,
-- notifications and the escrow side stay exactly as they are today.
create or replace function public.create_transfer_offer(
  p_conversation  uuid,
  p_title         text,
  p_amount        numeric,
  p_note          text default null,
  p_delivery_days int default null,
  p_supersedes    uuid default null,
  p_i_am_selling  boolean default true,
  p_asset_type    text default 'other',
  p_asset_label   text default null,
  p_asset_ref     text default null,
  p_proof_note    text default null,
  p_proof_url     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid    uuid := auth.uid();
  v_rules  json;
  v_res    json;
  v_deal   public.deals;
  v_id     uuid;
  v_asset  text := lower(trim(coalesce(p_asset_type, 'other')));
  v_seller uuid;
  v_buyer  uuid;
  v_s      public.transfer_settings;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  v_rules := public.transfer_asset_rules(v_asset);
  if v_rules is null then
    return json_build_object('error', 'Choose the type of thing you are transferring');
  end if;

  if length(trim(coalesce(p_asset_ref, ''))) < 2 then
    return json_build_object('error', 'Add the link or username of the account');
  end if;
  if length(coalesce(p_asset_ref, '')) > 300 then
    return json_build_object('error', 'That link is too long');
  end if;
  if v_asset = 'other' and length(trim(coalesce(p_asset_label, ''))) < 2 then
    return json_build_object('error', 'Say what you are transferring');
  end if;
  if length(trim(coalesce(p_proof_note, ''))) < 10 and coalesce(p_proof_url, '') = '' then
    return json_build_object('error', 'Add proof that you own it (a note or a screenshot)');
  end if;
  if length(coalesce(p_proof_note, '')) > 1000 then
    return json_build_object('error', 'Keep the proof note under 1000 characters');
  end if;
  if coalesce(p_proof_url, '') <> '' and p_proof_url !~* '^https?://' and position('/' in p_proof_url) = 0 then
    return json_build_object('error', 'The proof link must be a URL or an uploaded file');
  end if;

  -- The shared offer path does all the conversation, side and price checks.
  v_res := public.create_deal_offer(
    p_conversation, p_title, p_amount, p_note, p_delivery_days,
    null, p_supersedes, p_i_am_selling
  );

  if (v_res ->> 'deal_id') is null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = (v_res ->> 'deal_id')::uuid;
  select * into v_s from public.transfer_settings where id = true;

  v_seller := coalesce(v_deal.payee_id, v_deal.seller_id);
  v_buyer  := coalesce(v_deal.payer_id, v_deal.buyer_id);

  insert into public.transfer_offers
    (deal_id, conversation_id, created_by, seller_user, buyer_user,
     asset_type, asset_label, asset_ref, proof_note, proof_url,
     method, risk, status, ownership_deadline)
  values
    (v_deal.id, p_conversation, v_uid, v_seller, v_buyer,
     v_asset, nullif(trim(coalesce(p_asset_label, '')), ''), trim(p_asset_ref),
     nullif(trim(coalesce(p_proof_note, '')), ''), nullif(trim(coalesce(p_proof_url, '')), ''),
     v_rules ->> 'method', v_rules ->> 'risk', 'ownership_pending',
     now() + make_interval(hours => coalesce(v_s.ownership_hours, 24)))
  returning id into v_id;

  -- Tell the seller they have to prove ownership before any money can move.
  insert into public.notifications (user_id, title, body)
  values (v_seller,
          'Verify ownership to start the transfer',
          trim(p_title) || ' needs the ownership check before the buyer pays. Open the chat.');

  return json_build_object(
    'success', true,
    'deal_id', v_deal.id,
    'transfer_id', v_id,
    'method', v_rules ->> 'method',
    'risk', v_rules ->> 'risk'
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

revoke all on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) from public;
grant execute on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) to authenticated;

-- 11. Risk acknowledgement (both sides see the platform-ban warning) --------
create or replace function public.ack_transfer_risk(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_t   public.transfer_offers;
  v_d   public.deals;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  select * into v_d from public.deals where id = p_deal;
  if v_d is null then
    return json_build_object('error', 'Offer not found');
  end if;
  if v_uid <> v_d.buyer_id and v_uid <> v_d.seller_id then
    return json_build_object('error', 'This is not your offer');
  end if;

  update public.transfer_offers
     set risk_ack_seller = case when v_uid = seller_user then true else risk_ack_seller end,
         risk_ack_buyer  = case when v_uid = buyer_user  then true else risk_ack_buyer  end,
         updated_at = now()
   where deal_id = p_deal
  returning * into v_t;

  if v_t is null then
    return json_build_object('error', 'This offer is not a verified transfer');
  end if;

  insert into public.transfer_audit (deal_id, actor_id, action, detail)
  values (p_deal, v_uid, 'risk_acknowledged', null);

  return json_build_object('success', true);
end;
$$;

revoke all on function public.ack_transfer_risk(uuid) from public;
grant execute on function public.ack_transfer_risk(uuid) to authenticated;

-- 12. Server-only check writer -----------------------------------------------
-- Called by the transfer-verify edge function with the service role key. The
-- browser cannot execute it.
create or replace function public.transfer_record_check(
  p_deal    uuid,
  p_stage   text,     -- 'ownership' | 'transfer' | 'bot_token'
  p_passed  boolean,
  p_detail  jsonb,
  p_actor   uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_s public.transfer_settings;
  v_review_hours int;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t is null then
    return json_build_object('error', 'Transfer not found');
  end if;
  select * into v_d from public.deals where id = p_deal;
  select * into v_s from public.transfer_settings where id = true;

  if v_d.status::text = 'disputed' then
    return json_build_object('error', 'This deal is in dispute and frozen');
  end if;

  if p_stage = 'ownership' then
    if p_passed then
      update public.transfer_offers
         set status = 'ownership_verified',
             ownership_verified_at = now(),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Ownership verified',
              'The seller proved ownership of "' || v_t.asset_ref || '". You can now accept and pay into escrow.');
    else
      update public.transfer_offers
         set status = 'ownership_failed',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'ownership_verified' else 'ownership_failed' end);
  end if;

  if p_stage = 'transfer' then
    if p_passed then
      v_review_hours := case when v_t.risk = 'high'
                             then coalesce(v_s.high_risk_review_hours, 120)
                             else coalesce(v_s.review_hours, 24) end;

      update public.transfer_offers
         set status = 'review_window',
             transfer_verified_at = now(),
             review_started_at = now(),
             review_deadline = now() + make_interval(hours => v_review_hours),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;

      -- Verification replaces the seller's manual "delivered" tap: the buyer
      -- now has a review window, and then the money is released.
      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = p_deal;
      end if;

      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Transfer verified — review it',
              '"' || v_t.asset_ref || '" is now in your control. Check it, or open a dispute. Funds release after the review window.');
    else
      update public.transfer_offers
         set status = 'transfer_pending',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'review_window' else 'transfer_pending' end);
  end if;

  if p_stage = 'bot_token' then
    update public.transfer_offers
       set last_check = p_detail,
           last_check_at = now(),
           updated_at = now()
     where deal_id = p_deal;
    return json_build_object('success', true);
  end if;

  return json_build_object('error', 'Unknown check stage');
end;
$$;

revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from public;
revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from authenticated, anon;

-- 13. Server-only identity link -----------------------------------------------
create or replace function public.transfer_link_identity(
  p_user        uuid,
  p_provider    text,
  p_external_id text,
  p_display     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_user is null or length(trim(coalesce(p_external_id, ''))) = 0 then
    return json_build_object('error', 'Missing identity');
  end if;
  if p_provider not in ('telegram', 'discord', 'github', 'google') then
    return json_build_object('error', 'Unknown provider');
  end if;

  -- An external account belongs to one MelaSeek account only.
  delete from public.transfer_identity_links
   where provider = p_provider and user_id = p_user and external_id <> p_external_id;

  insert into public.transfer_identity_links (user_id, provider, external_id, display_name)
  values (p_user, p_provider, trim(p_external_id), p_display)
  on conflict (provider, user_id)
  do update set external_id = excluded.external_id,
                display_name = excluded.display_name,
                verified_at = now();
  return json_build_object('success', true);
exception when unique_violation then
  return json_build_object('error', 'That account is linked to another MelaSeek user');
end;
$$;

revoke all on function public.transfer_link_identity(uuid, text, text, text) from public;
revoke all on function public.transfer_link_identity(uuid, text, text, text) from authenticated, anon;

-- 14. Guards: no payment before ownership, no release before transfer ---------
create or replace function public.transfer_block_unverified_payment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id and t.ownership_verified_at is null
    ) then
      raise exception 'Ownership is not verified yet. The seller must prove the account first.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_block_unverified_payment on public.deals;
create trigger transfer_block_unverified_payment
  before update on public.deals
  for each row execute function public.transfer_block_unverified_payment();

create or replace function public.transfer_block_unverified_release()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text = 'released' and old.status::text <> 'released' then
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id
         and t.status not in ('review_window', 'released', 'admin_approved')
    ) then
      raise exception 'The transfer is not verified yet. The money stays in escrow.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_block_unverified_release on public.deals;
create trigger transfer_block_unverified_release
  before update on public.deals
  for each row execute function public.transfer_block_unverified_release();

-- 15. Timeouts and automatic settlement --------------------------------------
create or replace function public.settle_due_transfers()
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_s       public.transfer_settings;
  v_row     record;
  v_held    int := 0;
  v_paid    int := 0;
  v_expired int := 0;
begin
  select * into v_s from public.transfer_settings where id = true;

  -- A paid transfer that was never completed stays with an admin. Money is
  -- never refunded automatically: "transfer not proven: keep held".
  for v_row in
    update public.transfer_offers
       set status = 'held', updated_at = now()
     where status = 'transfer_pending'
       and transfer_deadline is not null
       and transfer_deadline < now()
    returning deal_id
  loop
    v_held := v_held + 1;
    insert into public.transfer_audit (deal_id, action, detail)
    values (v_row.deal_id, 'held_for_admin', jsonb_build_object('reason', 'transfer window ended'));
  end loop;

  -- Ownership never proven before the offer expired: close the offer.
  for v_row in
    select d.id
      from public.deals d
      join public.transfer_offers t on t.deal_id = d.id
     where d.status::text = 'pending'
       and t.ownership_verified_at is null
       and t.ownership_deadline is not null
       and t.ownership_deadline < now()
  loop
    v_expired := v_expired + 1;
    perform set_config('shega.deal_rpc', '1', true);
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where id = v_row.id and status::text = 'pending';
    update public.transfer_offers
       set status = 'ownership_expired', updated_at = now()
     where deal_id = v_row.id and ownership_verified_at is null;
  end loop;

  -- Review window ended, check passed, no dispute: pay the seller.
  for v_row in
    select d.id as deal_id, d.seller_id, d.buyer_id, t.id as transfer_id
      from public.deals d
      join public.transfer_offers t on t.deal_id = d.id
     where t.status = 'review_window'
       and t.review_deadline is not null
       and t.review_deadline < now()
       and d.status::text in ('paid', 'delivered')
       and not exists (select 1 from public.deal_disputes dd where dd.deal_id = d.id and dd.status = 'open')
  loop
    if (public._deal_settle(v_row.deal_id, 'release', null, 'Released after the review window') ->> 'success')::boolean is true then
      update public.transfer_offers
         set status = 'released', updated_at = now()
       where deal_id = v_row.deal_id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (v_row.deal_id, 'auto_released', jsonb_build_object('reason', 'review window ended without a dispute'));
      v_paid := v_paid + 1;
    end if;
  end loop;

  return json_build_object('success', true, 'paid', v_paid, 'held', v_held, 'expired', v_expired);
end;
$$;

revoke all on function public.settle_due_transfers() from public;
grant execute on function public.settle_due_transfers() to authenticated;

-- 16. Admin decisions ---------------------------------------------------------
create or replace function public.admin_resolve_transfer(
  p_deal     uuid,
  p_decision text,   -- 'release' | 'refund' | 'verify_transfer' | 'reject_transfer'
  p_note     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_t    public.transfer_offers;
  v_d    public.deals;
  v_res  json;
begin
  if not public.is_admin(v_uid) then
    return json_build_object('error', 'Admins only');
  end if;
  if length(trim(coalesce(p_note, ''))) < 5 then
    return json_build_object('error', 'Add a short note with the decision');
  end if;

  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t is null then
    return json_build_object('error', 'This deal is not a verified transfer');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d is null then
    return json_build_object('error', 'Deal not found');
  end if;

  if p_decision = 'verify_transfer' then
    update public.transfer_offers
       set status = 'admin_approved',
           transfer_verified_at = coalesce(transfer_verified_at, now()),
           admin_note = p_note,
           updated_at = now()
     where deal_id = p_deal;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_verified_transfer', jsonb_build_object('note', p_note));
    return json_build_object('success', true, 'message', 'Transfer confirmed by admin');
  end if;

  if p_decision = 'reject_transfer' then
    update public.transfer_offers
       set status = 'held', admin_note = p_note, updated_at = now()
     where deal_id = p_deal;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_rejected_transfer', jsonb_build_object('note', p_note));
    return json_build_object('success', true, 'message', 'Transfer marked unverified — funds stay held');
  end if;

  if p_decision = 'release' then
    -- An admin decision is the only path that can pay a transfer the system
    -- could not verify, and it is recorded in the audit log.
    update public.transfer_offers
       set status = 'admin_approved',
           transfer_verified_at = coalesce(transfer_verified_at, now()),
           admin_note = p_note,
           updated_at = now()
     where deal_id = p_deal;
    v_res := public._deal_settle(p_deal, 'release', v_uid, p_note);
    if (v_res ->> 'success')::boolean is true then
      update public.transfer_offers set status = 'released', updated_at = now() where deal_id = p_deal;
    end if;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_release', jsonb_build_object('note', p_note));
    return v_res;
  end if;

  if p_decision = 'refund' then
    v_res := public._deal_settle(p_deal, 'refund', v_uid, p_note);
    if (v_res ->> 'success')::boolean is true then
      update public.transfer_offers set status = 'refunded', admin_note = p_note, updated_at = now() where deal_id = p_deal;
    end if;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_refund', jsonb_build_object('note', p_note));
    return v_res;
  end if;

  return json_build_object('error', 'Unknown decision');
end;
$$;

revoke all on function public.admin_resolve_transfer(uuid, text, text) from public;
grant execute on function public.admin_resolve_transfer(uuid, text, text) to authenticated;
