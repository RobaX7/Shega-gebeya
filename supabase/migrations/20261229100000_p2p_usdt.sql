-- ============================================================================
-- P2P USDT settlement (USDT <-> ETB), peer to peer only
-- ============================================================================
--
-- The app never holds funds. Birr moves from the buyer to the seller directly,
-- USDT moves from the seller's wallet to the buyer's address. This schema only
-- records, verifies and notifies.
--
-- New pieces:
--   p2p_usdt_settings       limits and timeout, editable from the admin panel
--   p2p_usdt_kyc            identity review; only verified users may trade
--   p2p_usdt_offers         the sell offer and its lifecycle
--   p2p_usdt_settlements    buyer's amount, network and address
--   p2p_usdt_submissions    seller's txid and the verification result
--   p2p_usdt_audit          append-only trail for NBE reporting
--
-- Additive and idempotent. No escrow, no wallet debit, no platform balance.

-- ----------------------------------------------------------------- settings --
create table if not exists public.p2p_usdt_settings (
  id                       text primary key default 'main',
  min_usdt                 numeric not null default 10,
  max_usdt                 numeric not null default 10000,
  daily_limit_usdt         numeric not null default 20000,
  verification_timeout_hours int   not null default 24,
  offer_expiry_hours       int not null default 48,
  enabled                  boolean not null default true,
  updated_at               timestamptz not null default now()
);

insert into public.p2p_usdt_settings (id) values ('main') on conflict (id) do nothing;

alter table public.p2p_usdt_settings enable row level security;
revoke all on table public.p2p_usdt_settings from public;
grant select on table public.p2p_usdt_settings to authenticated;

drop policy if exists p2p_usdt_settings_read on public.p2p_usdt_settings;
create policy p2p_usdt_settings_read on public.p2p_usdt_settings
  for select using (true);

drop policy if exists p2p_usdt_settings_admin on public.p2p_usdt_settings;
create policy p2p_usdt_settings_admin on public.p2p_usdt_settings
  for update using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------- KYC --
create table if not exists public.p2p_usdt_kyc (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  status       text not null default 'pending'
               check (status in ('pending', 'verified', 'rejected')),
  full_name    text not null,
  id_type      text not null check (id_type in ('national_id', 'passport', 'kebele_id', 'driver_license')),
  id_number    text not null,
  phone        text,
  submitted_at timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  uuid,
  review_note  text,
  ip           text,
  user_agent   text
);

create index if not exists p2p_usdt_kyc_status_idx on public.p2p_usdt_kyc(status);

alter table public.p2p_usdt_kyc enable row level security;
revoke all on table public.p2p_usdt_kyc from public;
grant select on table public.p2p_usdt_kyc to authenticated;

drop policy if exists p2p_usdt_kyc_read on public.p2p_usdt_kyc;
create policy p2p_usdt_kyc_read on public.p2p_usdt_kyc
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- ------------------------------------------------------------------- offers --
create table if not exists public.p2p_usdt_offers (
  id              uuid primary key default gen_random_uuid(),
  seller_id       uuid not null references public.profiles(id) on delete cascade,
  buyer_id        uuid not null references public.profiles(id) on delete cascade,
  usdt_amount     numeric not null check (usdt_amount > 0),
  rate_etb        numeric not null check (rate_etb > 0),
  etb_total       numeric not null default 0,
  status          text not null default 'pending'
                  check (status in ('pending','accepted','details_submitted','verifying',
                                    'verified','failed','cancelled','expired')),
  note            text,
  accepted_at     timestamptz,
  birr_sent_at    timestamptz,
  birr_reference  text,
  completed_at    timestamptz,
  failure_reason  text,
  expires_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (seller_id <> buyer_id)
);

create index if not exists p2p_usdt_offers_seller_idx on public.p2p_usdt_offers(seller_id, created_at desc);
create index if not exists p2p_usdt_offers_buyer_idx on public.p2p_usdt_offers(buyer_id, created_at desc);
create index if not exists p2p_usdt_offers_status_idx on public.p2p_usdt_offers(status);

alter table public.p2p_usdt_offers enable row level security;
revoke all on table public.p2p_usdt_offers from public;
grant select on table public.p2p_usdt_offers to authenticated;

drop policy if exists p2p_usdt_offers_read on public.p2p_usdt_offers;
create policy p2p_usdt_offers_read on public.p2p_usdt_offers
  for select using (
    seller_id = auth.uid() or buyer_id = auth.uid() or public.is_admin(auth.uid())
  );

-- -------------------------------------------------------------- settlements --
create table if not exists public.p2p_usdt_settlements (
  id           uuid primary key default gen_random_uuid(),
  offer_id     uuid not null unique references public.p2p_usdt_offers(id) on delete cascade,
  buyer_id     uuid not null,
  usdt_amount  numeric not null check (usdt_amount > 0),
  network      text not null check (network in ('trc20','erc20','bep20','spl','polygon')),
  address      text not null,
  created_at   timestamptz not null default now(),
  ip           text,
  user_agent   text,
  verified_at  timestamptz
);

alter table public.p2p_usdt_settlements enable row level security;
revoke all on table public.p2p_usdt_settlements from public;
grant select on table public.p2p_usdt_settlements to authenticated;

drop policy if exists p2p_usdt_settlements_read on public.p2p_usdt_settlements;
create policy p2p_usdt_settlements_read on public.p2p_usdt_settlements
  for select using (
    buyer_id = auth.uid()
    or exists (select 1 from public.p2p_usdt_offers o
                where o.id = offer_id and (o.seller_id = auth.uid() or o.buyer_id = auth.uid()))
    or public.is_admin(auth.uid())
  );

-- -------------------------------------------------------------- submissions --
create table if not exists public.p2p_usdt_submissions (
  id             uuid primary key default gen_random_uuid(),
  offer_id       uuid not null references public.p2p_usdt_offers(id) on delete cascade,
  seller_id      uuid not null,
  network        text not null check (network in ('trc20','erc20','bep20','spl','polygon')),
  txid           text not null,
  status         text not null default 'pending'
                 check (status in ('pending','verified','failed','timed_out')),
  code           text,
  reason         text,
  confirmations  int,
  amount_usdt    numeric,
  to_address     text,
  token_address  text,
  chain_time     timestamptz,
  check_detail   jsonb,
  attempts       int not null default 0,
  next_check_at  timestamptz default now(),
  checked_at     timestamptz,
  created_at     timestamptz not null default now(),
  ip             text,
  user_agent     text
);

create index if not exists p2p_usdt_submissions_offer_idx on public.p2p_usdt_submissions(offer_id, created_at desc);
create index if not exists p2p_usdt_submissions_due_idx on public.p2p_usdt_submissions(status, next_check_at);
-- Double-submit guard: one txid may settle at most one order, on its network.
create unique index if not exists p2p_usdt_submissions_txid_uidx
  on public.p2p_usdt_submissions(network, lower(txid));

alter table public.p2p_usdt_submissions enable row level security;
revoke all on table public.p2p_usdt_submissions from public;
grant select on table public.p2p_usdt_submissions to authenticated;

drop policy if exists p2p_usdt_submissions_read on public.p2p_usdt_submissions;
create policy p2p_usdt_submissions_read on public.p2p_usdt_submissions
  for select using (
    seller_id = auth.uid()
    or exists (select 1 from public.p2p_usdt_offers o
                where o.id = offer_id and (o.seller_id = auth.uid() or o.buyer_id = auth.uid()))
    or public.is_admin(auth.uid())
  );

-- --------------------------------------------------------------------- audit --
create table if not exists public.p2p_usdt_audit (
  id         bigserial primary key,
  offer_id   uuid,
  actor_id   uuid,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  ip         text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists p2p_usdt_audit_offer_idx on public.p2p_usdt_audit(offer_id, created_at);
create index if not exists p2p_usdt_audit_created_idx on public.p2p_usdt_audit(created_at);

alter table public.p2p_usdt_audit enable row level security;
revoke all on table public.p2p_usdt_audit from public;
grant select on table public.p2p_usdt_audit to authenticated;

drop policy if exists p2p_usdt_audit_read on public.p2p_usdt_audit;
create policy p2p_usdt_audit_read on public.p2p_usdt_audit
  for select using (
    public.is_admin(auth.uid())
    or exists (select 1 from public.p2p_usdt_offers o
                where o.id = offer_id and (o.seller_id = auth.uid() or o.buyer_id = auth.uid()))
  );

-- ------------------------------------------------------------------- helpers --
create or replace function public.p2p_usdt_audit_add(
  p_offer uuid, p_actor uuid, p_action text, p_detail jsonb,
  p_ip text default null, p_user_agent text default null
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.p2p_usdt_audit (offer_id, actor_id, action, detail, ip, user_agent)
  values (p_offer, p_actor, p_action, coalesce(p_detail, '{}'::jsonb), p_ip, p_user_agent);
$$;

revoke all on function public.p2p_usdt_audit_add(uuid, uuid, text, jsonb, text, text) from public;

create or replace function public.p2p_usdt_kyc_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.p2p_usdt_kyc
     where user_id = p_user and status = 'verified'
  );
$$;

revoke all on function public.p2p_usdt_kyc_ok(uuid) from public;
grant execute on function public.p2p_usdt_kyc_ok(uuid) to authenticated;

create or replace function public.p2p_usdt_address_ok(p_network text, p_address text)
returns boolean
language sql
immutable
as $$
  select case p_network
    when 'trc20'   then p_address ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$'
    when 'erc20'   then p_address ~ '^0x[0-9a-fA-F]{40}$'
    when 'bep20'   then p_address ~ '^0x[0-9a-fA-F]{40}$'
    when 'polygon' then p_address ~ '^0x[0-9a-fA-F]{40}$'
    when 'spl'     then p_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
    else false
  end;
$$;

revoke all on function public.p2p_usdt_address_ok(text, text) from public;
grant execute on function public.p2p_usdt_address_ok(text, text) to authenticated;

/** Current limits plus what the caller has used today. */
create or replace function public.p2p_usdt_limits()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_s   public.p2p_usdt_settings;
  v_used numeric := 0;
begin
  select * into v_s from public.p2p_usdt_settings where id = 'main';
  if v_s is null then
    return jsonb_build_object('error', 'USDT limits are not configured');
  end if;
  if v_uid is not null then
    select coalesce(sum(usdt_amount), 0) into v_used
      from public.p2p_usdt_offers
     where (seller_id = v_uid or buyer_id = v_uid)
       and created_at >= date_trunc('day', now())
       and status not in ('cancelled', 'expired');
  end if;
  return jsonb_build_object(
    'enabled', v_s.enabled,
    'min_usdt', v_s.min_usdt,
    'max_usdt', v_s.max_usdt,
    'daily_limit_usdt', v_s.daily_limit_usdt,
    'verification_timeout_hours', v_s.verification_timeout_hours,
    'offer_expiry_hours', v_s.offer_expiry_hours,
    'used_today_usdt', v_used,
    'remaining_today_usdt', greatest(v_s.daily_limit_usdt - v_used, 0),
    'kyc_status', (select status from public.p2p_usdt_kyc where user_id = v_uid)
  );
end;
$$;

revoke all on function public.p2p_usdt_limits() from public;
grant execute on function public.p2p_usdt_limits() to authenticated;

/** Public fields of the two parties, for the offer screens. */
create or replace function public.p2p_usdt_profiles(p_ids uuid[])
returns table (id uuid, full_name text, username text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, p.username
    from public.profiles p
   where p.id = any (p_ids)
     and auth.uid() is not null;
$$;

revoke all on function public.p2p_usdt_profiles(uuid[]) from public;
grant execute on function public.p2p_usdt_profiles(uuid[]) to authenticated;

-- ----------------------------------------------------------------------- KYC --
create or replace function public.p2p_usdt_kyc_submit(
  p_full_name text,
  p_id_type   text,
  p_id_number text,
  p_phone     text default null,
  p_ip        text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.p2p_usdt_kyc;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 then
    return jsonb_build_object('error', 'Enter your full name as it appears on your ID');
  end if;
  if p_id_type not in ('national_id', 'passport', 'kebele_id', 'driver_license') then
    return jsonb_build_object('error', 'Choose a valid ID type');
  end if;
  if length(trim(coalesce(p_id_number, ''))) < 5 then
    return jsonb_build_object('error', 'Enter a valid ID number');
  end if;

  select * into v_row from public.p2p_usdt_kyc where user_id = v_uid for update;
  if v_row.status = 'verified' then
    return jsonb_build_object('error', 'Your identity is already verified');
  end if;
  if v_row.status = 'pending' then
    return jsonb_build_object('error', 'Your identity review is already waiting');
  end if;

  insert into public.p2p_usdt_kyc
    (user_id, status, full_name, id_type, id_number, phone, submitted_at, ip, user_agent,
     reviewed_at, reviewed_by, review_note)
  values
    (v_uid, 'pending', trim(p_full_name), p_id_type, trim(p_id_number),
     nullif(trim(coalesce(p_phone, '')), ''), now(), p_ip, p_user_agent, null, null, null)
  on conflict (user_id) do update
    set status = 'pending',
        full_name = excluded.full_name,
        id_type = excluded.id_type,
        id_number = excluded.id_number,
        phone = excluded.phone,
        submitted_at = now(),
        ip = excluded.ip,
        user_agent = excluded.user_agent,
        reviewed_at = null,
        reviewed_by = null,
        review_note = null;

  perform public.p2p_usdt_audit_add(
    null, v_uid, 'kyc.submitted',
    jsonb_build_object('id_type', p_id_type, 'name', trim(p_full_name)),
    p_ip, p_user_agent);

  insert into public.notifications (user_id, title, body)
  values (v_uid, 'Identity sent for review',
          'MelaSeek support will check your ID. You can trade USDT when it is approved.');

  return jsonb_build_object('success', true, 'status', 'pending');
end;
$$;

revoke all on function public.p2p_usdt_kyc_submit(text, text, text, text, text, text) from public;
grant execute on function public.p2p_usdt_kyc_submit(text, text, text, text, text, text) to authenticated;

create or replace function public.p2p_usdt_kyc_review(
  p_user   uuid,
  p_status text,
  p_note   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_admin(v_uid) then
    return jsonb_build_object('error', 'Only an admin can review identity');
  end if;
  if p_status not in ('verified', 'rejected') then
    return jsonb_build_object('error', 'Choose verified or rejected');
  end if;
  if not exists (select 1 from public.p2p_usdt_kyc where user_id = p_user) then
    return jsonb_build_object('error', 'That identity was not submitted');
  end if;

  update public.p2p_usdt_kyc
     set status = p_status,
         reviewed_at = now(),
         reviewed_by = v_uid,
         review_note = nullif(trim(coalesce(p_note, '')), '')
   where user_id = p_user;

  perform public.p2p_usdt_audit_add(
    null, v_uid, 'kyc.' || p_status,
    jsonb_build_object('user_id', p_user, 'note', p_note), null, null);

  insert into public.notifications (user_id, title, body)
  values (
    p_user,
    case when p_status = 'verified' then 'Identity verified' else 'Identity review failed' end,
    case when p_status = 'verified'
         then 'You can now create and accept USDT offers on MelaSeek.'
         else coalesce(nullif(trim(p_note), ''), 'Your ID could not be verified. Send it again with a clear photo.') end
  );

  return jsonb_build_object('success', true, 'status', p_status);
end;
$$;

revoke all on function public.p2p_usdt_kyc_review(uuid, text, text) from public;
grant execute on function public.p2p_usdt_kyc_review(uuid, text, text) to authenticated;

-- -------------------------------------------------------------------- create --
create or replace function public.p2p_usdt_offer_create(
  p_buyer_input text,
  p_usdt_amount numeric,
  p_rate_etb    numeric,
  p_note        text default null,
  p_ip          text default null,
  p_user_agent  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_s      public.p2p_usdt_settings;
  v_target jsonb;
  v_buyer  uuid;
  v_used   numeric := 0;
  v_id     uuid;
  v_name   text;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;
  if not public.p2p_usdt_kyc_ok(v_uid) then
    return jsonb_build_object('error', 'Verify your identity before you trade USDT');
  end if;

  select * into v_s from public.p2p_usdt_settings where id = 'main';
  if v_s is null or not v_s.enabled then
    return jsonb_build_object('error', 'USDT trading is turned off right now');
  end if;

  if p_usdt_amount is null or p_usdt_amount <= 0 then
    return jsonb_build_object('error', 'Enter the USDT amount');
  end if;
  if p_rate_etb is null or p_rate_etb <= 0 then
    return jsonb_build_object('error', 'Enter the rate in ETB per USDT');
  end if;
  if p_usdt_amount < v_s.min_usdt then
    return jsonb_build_object('error', 'The smallest offer is ' || v_s.min_usdt::text || ' USDT');
  end if;
  if p_usdt_amount > v_s.max_usdt then
    return jsonb_build_object('error', 'The largest offer is ' || v_s.max_usdt::text || ' USDT');
  end if;

  select coalesce(sum(usdt_amount), 0) into v_used
    from public.p2p_usdt_offers
   where seller_id = v_uid
     and created_at >= date_trunc('day', now())
     and status not in ('cancelled', 'expired');
  if v_used + p_usdt_amount > v_s.daily_limit_usdt then
    return jsonb_build_object('error',
      'This goes over your daily limit of ' || v_s.daily_limit_usdt::text || ' USDT');
  end if;

  v_target := public.resolve_transfer_recipient(p_buyer_input);
  if not coalesce((v_target ->> 'found')::boolean, false) then
    return jsonb_build_object('error', 'That buyer was not found. Use @username, email or member ID');
  end if;
  if coalesce((v_target ->> 'is_self')::boolean, false) then
    return jsonb_build_object('error', 'Pick another person. You cannot sell to yourself');
  end if;
  v_buyer := (v_target ->> 'id')::uuid;

  insert into public.p2p_usdt_offers
    (seller_id, buyer_id, usdt_amount, rate_etb, etb_total, status, note, expires_at)
  values
    (v_uid, v_buyer, p_usdt_amount, p_rate_etb, round(p_usdt_amount * p_rate_etb, 2),
     'pending', nullif(trim(coalesce(p_note, '')), ''),
     now() + make_interval(hours => v_s.offer_expiry_hours))
  returning id into v_id;

  perform public.p2p_usdt_audit_add(
    v_id, v_uid, 'offer.created',
    jsonb_build_object(
      'seller_id', v_uid, 'buyer_id', v_buyer,
      'usdt_amount', p_usdt_amount, 'rate_etb', p_rate_etb,
      'etb_total', round(p_usdt_amount * p_rate_etb, 2)),
    p_ip, p_user_agent);

  select coalesce(nullif(full_name, ''), '@' || username, 'A seller') into v_name
    from public.profiles where id = v_uid;

  insert into public.notifications (user_id, title, body)
  values (v_buyer, 'New USDT offer',
          v_name || ' offers to sell you ' || p_usdt_amount::text || ' USDT at ' ||
          p_rate_etb::text || ' ETB. Open USDT to accept.');

  return jsonb_build_object(
    'success', true, 'offer_id', v_id, 'buyer_id', v_buyer,
    'etb_total', round(p_usdt_amount * p_rate_etb, 2),
    'expires_at', now() + make_interval(hours => v_s.offer_expiry_hours));
end;
$$;

revoke all on function public.p2p_usdt_offer_create(text, numeric, numeric, text, text, text) from public;
grant execute on function public.p2p_usdt_offer_create(text, numeric, numeric, text, text, text) to authenticated;

-- -------------------------------------------------------------------- accept --
create or replace function public.p2p_usdt_offer_accept(
  p_offer uuid,
  p_birr_reference text default null,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_o    public.p2p_usdt_offers;
  v_s    public.p2p_usdt_settings;
  v_used numeric := 0;
  v_name text;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;
  if not public.p2p_usdt_kyc_ok(v_uid) then
    return jsonb_build_object('error', 'Verify your identity before you trade USDT');
  end if;

  select * into v_o from public.p2p_usdt_offers where id = p_offer for update;
  if v_o is null then
    return jsonb_build_object('error', 'Offer not found');
  end if;
  if v_o.buyer_id <> v_uid then
    return jsonb_build_object('error', 'This offer is not for you');
  end if;
  if v_o.status = 'accepted' then
    return jsonb_build_object('success', true, 'already_accepted', true, 'status', 'accepted');
  end if;
  if v_o.status <> 'pending' then
    return jsonb_build_object('error', 'This offer is no longer waiting for you');
  end if;
  if v_o.expires_at is not null and v_o.expires_at < now() then
    return jsonb_build_object('error', 'This offer expired. Ask the seller for a new one');
  end if;

  select * into v_s from public.p2p_usdt_settings where id = 'main';
  select coalesce(sum(usdt_amount), 0) into v_used
    from public.p2p_usdt_offers
   where buyer_id = v_uid
     and accepted_at is not null
     and accepted_at >= date_trunc('day', now())
     and status not in ('cancelled', 'expired');
  if v_used + v_o.usdt_amount > coalesce(v_s.daily_limit_usdt, 0) then
    return jsonb_build_object('error',
      'This goes over your daily limit of ' || coalesce(v_s.daily_limit_usdt, 0)::text || ' USDT');
  end if;

  update public.p2p_usdt_offers
     set status = 'accepted',
         accepted_at = now(),
         birr_sent_at = case when nullif(trim(coalesce(p_birr_reference, '')), '') is null
                             then null else now() end,
         birr_reference = nullif(trim(coalesce(p_birr_reference, '')), ''),
         updated_at = now()
   where id = p_offer;

  perform public.p2p_usdt_audit_add(
    p_offer, v_uid, 'offer.accepted',
    jsonb_build_object('buyer_id', v_uid, 'usdt_amount', v_o.usdt_amount,
                       'birr_reference', p_birr_reference,
                       'birr_sent', nullif(trim(coalesce(p_birr_reference, '')), '') is not null),
    p_ip, p_user_agent);

  select coalesce(nullif(full_name, ''), '@' || username, 'A buyer') into v_name
    from public.profiles where id = v_uid;

  insert into public.notifications (user_id, title, body)
  values (v_o.seller_id, v_name || ' accepted your offer to buy USD',
          'The buyer accepted ' || v_o.usdt_amount::text || ' USDT at ' || v_o.rate_etb::text ||
          ' ETB. Wait for the USDT address, then send the coins.');

  insert into public.notifications (user_id, title, body)
  values (v_uid, 'Offer accepted',
          'Send ' || v_o.etb_total::text || ' ETB from your wallet to the seller, then add your USDT address.');

  return jsonb_build_object('success', true, 'status', 'accepted', 'etb_total', v_o.etb_total);
end;
$$;

revoke all on function public.p2p_usdt_offer_accept(uuid, text, text, text) from public;
grant execute on function public.p2p_usdt_offer_accept(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------- settlement --
create or replace function public.p2p_usdt_settlement_submit(
  p_offer      uuid,
  p_usdt_amount numeric,
  p_network    text,
  p_address    text,
  p_ip         text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_o   public.p2p_usdt_offers;
  v_net public.p2p_usdt_settlements;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;

  select * into v_o from public.p2p_usdt_offers where id = p_offer for update;
  if v_o is null then
    return jsonb_build_object('error', 'Offer not found');
  end if;
  if v_o.buyer_id <> v_uid then
    return jsonb_build_object('error', 'Only the buyer can add the USDT address');
  end if;
  if v_o.status not in ('accepted', 'details_submitted') then
    return jsonb_build_object('error', 'Accept the offer first');
  end if;

  if p_network not in ('trc20', 'erc20', 'bep20', 'spl', 'polygon') then
    return jsonb_build_object('error', 'Choose one of the five supported networks');
  end if;
  if p_usdt_amount is null or p_usdt_amount <= 0 then
    return jsonb_build_object('error', 'Enter the USDT amount you want');
  end if;
  if p_usdt_amount > v_o.usdt_amount then
    return jsonb_build_object('error',
      'You can ask for at most ' || v_o.usdt_amount::text || ' USDT');
  end if;
  if not public.p2p_usdt_address_ok(p_network, trim(coalesce(p_address, ''))) then
    return jsonb_build_object('error',
      'That address is not valid on ' || upper(p_network) || '. Check it and try again');
  end if;

  insert into public.p2p_usdt_settlements
    (offer_id, buyer_id, usdt_amount, network, address, ip, user_agent)
  values
    (p_offer, v_uid, p_usdt_amount, p_network, trim(p_address), p_ip, p_user_agent)
  on conflict (offer_id) do update
    set usdt_amount = excluded.usdt_amount,
        network = excluded.network,
        address = excluded.address,
        ip = excluded.ip,
        user_agent = excluded.user_agent,
        created_at = now()
  returning * into v_net;

  update public.p2p_usdt_offers
     set status = 'details_submitted', updated_at = now()
   where id = p_offer;

  perform public.p2p_usdt_audit_add(
    p_offer, v_uid, 'settlement.submitted',
    jsonb_build_object('usdt_amount', p_usdt_amount, 'network', p_network,
                       'address', trim(p_address)),
    p_ip, p_user_agent);

  insert into public.notifications (user_id, title, body)
  values (v_o.seller_id, 'Send the USDT now',
          'Send exactly ' || p_usdt_amount::text || ' USDT on ' || upper(p_network) ||
          ' to ' || trim(p_address) || '. Then add the transaction id in MelaSeek.');

  insert into public.notifications (user_id, title, body)
  values (v_uid, 'USDT address saved',
          'The seller was told to send ' || p_usdt_amount::text || ' USDT on ' ||
          upper(p_network) || ' to your address.');

  return jsonb_build_object('success', true, 'status', 'details_submitted',
                            'settlement_id', v_net.id);
end;
$$;

revoke all on function public.p2p_usdt_settlement_submit(uuid, numeric, text, text, text, text) from public;
grant execute on function public.p2p_usdt_settlement_submit(uuid, numeric, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- tx submit --
create or replace function public.p2p_usdt_tx_submit(
  p_offer uuid,
  p_txid  text,
  p_ip    text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_o     public.p2p_usdt_offers;
  v_s     public.p2p_usdt_settlements;
  v_net   text;
  v_id    uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;

  select * into v_o from public.p2p_usdt_offers where id = p_offer for update;
  if v_o is null then
    return jsonb_build_object('error', 'Offer not found');
  end if;
  if v_o.seller_id <> v_uid then
    return jsonb_build_object('error', 'Only the seller can add the transaction id');
  end if;
  if v_o.status not in ('details_submitted', 'verifying', 'failed') then
    return jsonb_build_object('error', 'Wait for the buyer to send the USDT address first');
  end if;

  select * into v_s from public.p2p_usdt_settlements where offer_id = p_offer;
  if v_s is null then
    return jsonb_build_object('error', 'The buyer has not added an address yet');
  end if;
  if length(trim(coalesce(p_txid, ''))) < 32 then
    return jsonb_build_object('error', 'Paste the full transaction id');
  end if;

  v_net := v_s.network;

  begin
    insert into public.p2p_usdt_submissions
      (offer_id, seller_id, network, txid, status, next_check_at, ip, user_agent)
    values
      (p_offer, v_uid, v_net, trim(p_txid), 'pending', now(), p_ip, p_user_agent)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('error', 'This transaction id was already used for another settlement');
  end;

  update public.p2p_usdt_offers
     set status = 'verifying', updated_at = now()
   where id = p_offer;

  perform public.p2p_usdt_audit_add(
    p_offer, v_uid, 'tx.submitted',
    jsonb_build_object('network', v_net, 'txid', trim(p_txid), 'submission_id', v_id),
    p_ip, p_user_agent);

  insert into public.notifications (user_id, title, body)
  values (v_o.buyer_id, 'Seller submitted the transaction id',
          'MelaSeek is checking the ' || upper(v_net) || ' transfer on chain now.');

  insert into public.notifications (user_id, title, body)
  values (v_uid, 'Verification started',
          'We are checking that the USDT arrived at the buyer address. This can take a few minutes.');

  return jsonb_build_object('success', true, 'status', 'verifying', 'submission_id', v_id);
end;
$$;

revoke all on function public.p2p_usdt_tx_submit(uuid, text, text, text) from public;
grant execute on function public.p2p_usdt_tx_submit(uuid, text, text, text) to authenticated;

-- -------------------------------------------------------- apply verification --
-- Called only by the usdt-verify / usdt-watch edge functions with the service
-- role. The browser can never write a result.
create or replace function public.p2p_usdt_apply_verification(
  p_submission uuid,
  p_status     text,
  p_code       text,
  p_reason     text,
  p_confirmations int default null,
  p_amount     numeric default null,
  p_to         text default null,
  p_token      text default null,
  p_chain_time timestamptz default null,
  p_detail     jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s   public.p2p_usdt_submissions;
  v_o   public.p2p_usdt_offers;
  v_t   public.p2p_usdt_settings;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    return jsonb_build_object('error', 'Only the verification service can write a result');
  end if;
  if p_status not in ('pending', 'verified', 'failed') then
    return jsonb_build_object('error', 'Unknown verification result');
  end if;

  select * into v_s from public.p2p_usdt_submissions where id = p_submission for update;
  if v_s is null then
    return jsonb_build_object('error', 'Submission not found');
  end if;
  if v_s.status in ('verified', 'timed_out') then
    return jsonb_build_object('success', true, 'status', v_s.status, 'unchanged', true);
  end if;

  select * into v_o from public.p2p_usdt_offers where id = v_s.offer_id for update;
  select * into v_t from public.p2p_usdt_settings where id = 'main';

  update public.p2p_usdt_submissions
     set status = p_status,
         code = p_code,
         reason = p_reason,
         confirmations = p_confirmations,
         amount_usdt = p_amount,
         to_address = p_to,
         token_address = p_token,
         chain_time = p_chain_time,
         check_detail = coalesce(p_detail, '{}'::jsonb),
         attempts = attempts + 1,
         checked_at = now(),
         next_check_at = case when p_status = 'pending'
                              then now() + interval '1 minute' else null end
   where id = p_submission;

  perform public.p2p_usdt_audit_add(
    v_s.offer_id, null, 'verification.' || p_status,
    jsonb_build_object('submission_id', p_submission, 'code', p_code,
                       'reason', p_reason, 'confirmations', p_confirmations,
                       'amount_usdt', p_amount, 'to', p_to, 'network', v_s.network,
                       'txid', v_s.txid),
    null, null);

  if p_status = 'pending' then
    update public.p2p_usdt_offers
       set status = 'verifying', updated_at = now()
     where id = v_s.offer_id;

    insert into public.notifications (user_id, title, body)
    values (v_o.seller_id, 'Verification is still waiting',
            coalesce(p_reason, 'The transfer needs more confirmations. We check again in a minute.'));
    return jsonb_build_object('success', true, 'status', 'pending');
  end if;

  if p_status = 'verified' then
    update public.p2p_usdt_offers
       set status = 'verified', completed_at = now(), failure_reason = null, updated_at = now()
     where id = v_s.offer_id;
    update public.p2p_usdt_settlements
       set verified_at = now()
     where offer_id = v_s.offer_id;

    perform public.p2p_usdt_audit_add(
      v_s.offer_id, null, 'offer.completed',
      jsonb_build_object('txid', v_s.txid, 'network', v_s.network), null, null);

    insert into public.notifications (user_id, title, body)
    values (v_o.seller_id, 'USDT delivery verified',
            'MelaSeek confirmed ' || coalesce(p_amount, v_o.usdt_amount)::text ||
            ' USDT reached the buyer on ' || upper(v_s.network) || '. The order is complete.');

    insert into public.notifications (user_id, title, body)
    values (v_o.buyer_id, 'USDT received — order complete',
            'The ' || upper(v_s.network) || ' transfer was verified on chain. ' ||
            coalesce(p_amount, v_o.usdt_amount)::text || ' USDT is in your address.');

    return jsonb_build_object('success', true, 'status', 'verified');
  end if;

  update public.p2p_usdt_offers
     set status = 'failed',
         failure_reason = coalesce(p_reason, 'Verification failed'),
         updated_at = now()
   where id = v_s.offer_id;

  perform public.p2p_usdt_audit_add(
    v_s.offer_id, null, 'offer.failed',
    jsonb_build_object('txid', v_s.txid, 'code', p_code, 'reason', p_reason), null, null);

  insert into public.notifications (user_id, title, body)
  values (v_o.seller_id, 'USDT verification failed',
          coalesce(p_reason, 'The transfer could not be verified') ||
          '. Check the network, the address and the amount, then send it again.');

  insert into public.notifications (user_id, title, body)
  values (v_o.buyer_id, 'USDT not verified yet',
          coalesce(p_reason, 'The transfer could not be verified') ||
          '. The seller must send the USDT again.');

  return jsonb_build_object('success', true, 'status', 'failed');
end;
$$;

revoke all on function public.p2p_usdt_apply_verification(uuid, text, text, text, int, numeric, text, text, timestamptz, jsonb) from public;
grant execute on function public.p2p_usdt_apply_verification(uuid, text, text, text, int, numeric, text, text, timestamptz, jsonb) to service_role;

-- ------------------------------------------------------------- due re-checks --
create or replace function public.p2p_usdt_due_checks(p_limit int default 5)
returns table (
  submission_id uuid, offer_id uuid, seller_id uuid, network text, txid text,
  address text, expected_amount numeric, accepted_at timestamptz,
  attempts int, created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select s.id, s.offer_id, s.seller_id, s.network, s.txid,
         st.address, st.usdt_amount, o.accepted_at, s.attempts, s.created_at
    from public.p2p_usdt_submissions s
    join public.p2p_usdt_offers o on o.id = s.offer_id
    join public.p2p_usdt_settlements st on st.offer_id = s.offer_id
   where s.status = 'pending'
     and (s.next_check_at is null or s.next_check_at <= now())
   order by s.created_at
   limit greatest(1, coalesce(p_limit, 5));
$$;

revoke all on function public.p2p_usdt_due_checks(int) from public;
grant execute on function public.p2p_usdt_due_checks(int) to service_role;

-- ------------------------------------------------------------------ timeout --
create or replace function public.p2p_usdt_expire()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s public.p2p_usdt_settings;
  v_expired int := 0;
  v_timed int := 0;
  v_row record;
begin
  select * into v_s from public.p2p_usdt_settings where id = 'main';

  update public.p2p_usdt_offers
     set status = 'expired', updated_at = now()
   where status = 'pending'
     and expires_at is not null
     and expires_at < now();
  get diagnostics v_expired = row_count;

  for v_row in
    select s.id, s.offer_id, o.seller_id, o.buyer_id
      from public.p2p_usdt_submissions s
      join public.p2p_usdt_offers o on o.id = s.offer_id
     where s.status = 'pending'
       and s.created_at < now() - make_interval(hours => coalesce(v_s.verification_timeout_hours, 24))
  loop
    update public.p2p_usdt_submissions
       set status = 'timed_out', code = 'timed_out', checked_at = now(), next_check_at = null,
           reason = 'The transfer was not confirmed in time.'
     where id = v_row.id;

    update public.p2p_usdt_offers
       set status = 'failed',
           failure_reason = 'Verification timed out. Contact support with the transaction id.',
           updated_at = now()
     where id = v_row.offer_id and status <> 'verified';

    perform public.p2p_usdt_audit_add(
      v_row.offer_id, null, 'verification.timed_out',
      jsonb_build_object('submission_id', v_row.id), null, null);

    insert into public.notifications (user_id, title, body)
    values (v_row.seller_id, 'USDT verification timed out',
            'The transfer was not confirmed in time. Contact MelaSeek support with the transaction id.');

    insert into public.notifications (user_id, title, body)
    values (v_row.buyer_id, 'USDT verification timed out',
            'The seller transfer was not confirmed in time. Contact MelaSeek support.');

    v_timed := v_timed + 1;
  end loop;

  return jsonb_build_object('success', true, 'expired_offers', v_expired, 'timed_out', v_timed);
end;
$$;

revoke all on function public.p2p_usdt_expire() from public;
grant execute on function public.p2p_usdt_expire() to service_role;

-- ------------------------------------------------------------------- cancel --
create or replace function public.p2p_usdt_offer_cancel(p_offer uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_o   public.p2p_usdt_offers;
  v_other uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;

  select * into v_o from public.p2p_usdt_offers where id = p_offer for update;
  if v_o is null then
    return jsonb_build_object('error', 'Offer not found');
  end if;
  if v_uid <> v_o.seller_id and v_uid <> v_o.buyer_id then
    return jsonb_build_object('error', 'This is not your offer');
  end if;
  if v_o.status not in ('pending', 'accepted', 'details_submitted') then
    return jsonb_build_object('error', 'This offer can no longer be cancelled');
  end if;

  update public.p2p_usdt_offers
     set status = 'cancelled',
         failure_reason = nullif(trim(coalesce(p_reason, '')), ''),
         updated_at = now()
   where id = p_offer;

  perform public.p2p_usdt_audit_add(
    p_offer, v_uid, 'offer.cancelled',
    jsonb_build_object('reason', p_reason), null, null);

  v_other := case when v_uid = v_o.seller_id then v_o.buyer_id else v_o.seller_id end;

  insert into public.notifications (user_id, title, body)
  values (v_other, 'USDT offer cancelled',
          'The offer for ' || v_o.usdt_amount::text || ' USDT was cancelled.');

  return jsonb_build_object('success', true, 'status', 'cancelled');
end;
$$;

revoke all on function public.p2p_usdt_offer_cancel(uuid, text) from public;
grant execute on function public.p2p_usdt_offer_cancel(uuid, text) to authenticated;

-- ------------------------------------------------------------------- report --
-- One flat record per offer, with the settlement, the transaction and its
-- result. Admins read it directly; support can export it as CSV for the NBE.
create or replace function public.p2p_usdt_report(
  p_from date default null,
  p_to   date default null
)
returns table (
  offer_id uuid,
  created_at timestamptz,
  accepted_at timestamptz,
  completed_at timestamptz,
  status text,
  seller_id uuid,
  seller_name text,
  buyer_id uuid,
  buyer_name text,
  usdt_amount numeric,
  rate_etb numeric,
  etb_total numeric,
  network text,
  address text,
  settlement_amount numeric,
  txid text,
  tx_status text,
  tx_code text,
  tx_reason text,
  confirmations int,
  chain_time timestamptz,
  verified_at timestamptz,
  audit_events bigint,
  last_ip text,
  last_device text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin(auth.uid()) then
    raise exception 'Only an admin can export the USDT report';
  end if;

  return query
    select o.id, o.created_at, o.accepted_at, o.completed_at, o.status,
           o.seller_id, sp.full_name, o.buyer_id, bp.full_name,
           o.usdt_amount, o.rate_etb, o.etb_total,
           st.network, st.address, st.usdt_amount,
           sub.txid, sub.status, sub.code, sub.reason, sub.confirmations,
           sub.chain_time, st.verified_at,
           (select count(*) from public.p2p_usdt_audit a where a.offer_id = o.id),
           last_audit.ip, last_audit.user_agent
      from public.p2p_usdt_offers o
      left join public.profiles sp on sp.id = o.seller_id
      left join public.profiles bp on bp.id = o.buyer_id
      left join public.p2p_usdt_settlements st on st.offer_id = o.id
      left join lateral (
        select * from public.p2p_usdt_submissions s
         where s.offer_id = o.id order by s.created_at desc limit 1
      ) sub on true
      left join lateral (
        select a.ip, a.user_agent from public.p2p_usdt_audit a
         where a.offer_id = o.id order by a.created_at desc limit 1
      ) last_audit on true
     where (p_from is null or o.created_at >= p_from::timestamptz)
       and (p_to is null or o.created_at < (p_to + 1)::timestamptz)
     order by o.created_at desc;
end;
$$;

revoke all on function public.p2p_usdt_report(date, date) from public;
grant execute on function public.p2p_usdt_report(date, date) to authenticated;

-- --------------------------------------------------------------- housekeeping --
create index if not exists p2p_usdt_offers_expires_idx on public.p2p_usdt_offers(expires_at);

comment on table public.p2p_usdt_offers is
  'P2P USDT sell offers. MelaSeek never holds birr or USDT; it records, verifies and notifies.';
comment on table public.p2p_usdt_audit is
  'Append-only audit trail for USDT offers and settlements, kept for NBE reporting.';

notify pgrst, 'reload schema';
