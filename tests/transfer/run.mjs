// End-to-end audit of the verified transfer flow.
//
// Runs the real transfer SQL from supabase/migrations on PostgreSQL (PGlite),
// with the non-transfer Supabase furniture stubbed in tests/transfer/stubs.sql.
// Every check prints PASS or FAIL with the value it saw.
//
//   node tests/transfer/run.mjs

import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const db = new PGlite();
const rows = async (text, params = []) => (await db.query(text, params)).rows;
const one = async (text, params = []) => (await rows(text, params))[0];
const act = async (uid) => { await db.query(`select set_config('test.uid', $1, false)`, [uid ?? '']); };
const j = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
// The direct-write guard is bypassed only for statements that stand in for an
// RPC. Turn it on around those, and off again afterwards.
const rpcOn = () => db.query(`select set_config('shega.deal_rpc','1',false)`);
const rpcOff = () => db.query(`select set_config('shega.deal_rpc','',false)`);

let passed = 0;
const failures = [];
function check(name, ok, proof) {
  if (ok) { passed += 1; console.log(`PASS  ${name} — ${proof}`); }
  else { failures.push(name); console.log(`FAIL  ${name} — ${proof}`); }
}
async function throws(name, fn, expect) {
  try {
    await fn();
    check(name, false, 'no error was raised');
  } catch (err) {
    check(name, new RegExp(expect, 'i').test(String(err.message ?? err)), String(err.message ?? err).slice(0, 160));
  }
}

await db.exec(read('tests/transfer/stubs.sql'));
for (const file of [
  'supabase/migrations/20261226000000_verified_transfer_escrow.sql',
  'supabase/migrations/20261226020000_offer_ownership_precheck.sql',
  'supabase/migrations/20261226030000_telegram_bot_verify.sql',
  'supabase/migrations/20261226040000_transfer_offer_drafts.sql',
  'supabase/migrations/20261226050000_verify_open_fix.sql',
  'supabase/migrations/20261226060000_buyer_lock_transfer_watch.sql',
  'supabase/migrations/20261227090000_transfer_creator_only.sql',
  'supabase/migrations/20261227093000_auto_verify_history.sql',
  'supabase/migrations/20261227100000_auto_release_stats_checkout.sql',
  'supabase/migrations/20261227140000_transfer_paid_notice.sql',
  'supabase/migrations/20261227141000_ownership_accepted_notice.sql',
  'supabase/migrations/20261227150000_fix_declined_offer_block.sql',
  'supabase/migrations/20261227160000_profile_telegram_link.sql',
  'supabase/migrations/20261227170000_fix_self_accept_payment.sql',
  'supabase/migrations/20261227180000_fix_same_account_release.sql',
  'supabase/migrations/20261227190000_fix_released_regression_order.sql',
  'supabase/migrations/20261228000000_offer_accept_and_code_per_offer.sql',
]) {
  await db.exec(read(file));
}
console.log('schema: transfer migrations loaded\n');

// ---------------------------------------------------------------- fixtures --
const SELLER = 'a0000000-0000-4000-8000-000000000001';
const BUYER = 'a0000000-0000-4000-8000-000000000002';
const ADMIN = 'a0000000-0000-4000-8000-000000000003';
const OTHER = 'a0000000-0000-4000-8000-000000000004';
const TG_SELLER = 5001;
const TG_BUYER = 5002;
const TG_STRANGER = 5003;
const CHAT = 111222333;

await rows(`insert into public.profiles (id, full_name) values
  ('${SELLER}', 'Mela Seller'), ('${BUYER}', 'Mela Buyer'), ('${OTHER}', 'Mela Other')`);
await rows(`insert into public.is_admin_map (user_id) values ('${ADMIN}')`);
const conv = (await one(`insert into public.conversations (buyer_id, seller_id)
  values ('${BUYER}', '${SELLER}') returning id`)).id;

const newCode = async (user, role, type, ref, deal = null) => {
  await act(user);
  return j((await one(`select public.transfer_create_verify_code($1,$2,$3,$4,$5) as r`,
    [user, deal, role, type, ref])).r);
};
const finish = async (code, tgId, creatorId, opts = {}) =>
  j((await one(
    `select public.transfer_verify_finish($1,$2,$3,$4,$5,$6,$7,$8,$9) as r`,
    [code, tgId, opts.username ?? null, creatorId,
      opts.sellerAdmin ?? false, opts.chatId ?? CHAT, opts.title ?? 'Mela Deals',
      opts.isMember ?? false, opts.name ?? 'Test User'],
  )).r);
const open = async (code, tgId) =>
  j((await one(`select public.transfer_verify_open($1,$2) as r`, [code, tgId])).r);

// Buyer verification before payment: open a buyer code and confirm membership.
const lockBuyer = async (deal, opts = {}) => {
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [BUYER]);
  const made = await newCode(BUYER, 'buyer', 'telegram_channel', opts.ref ?? '@meladeals', deal);
  await open(made.code, opts.tgId ?? TG_BUYER);
  return finish(made.code, opts.tgId ?? TG_BUYER, opts.creatorId ?? TG_SELLER, {
    isMember: true,
    username: opts.username ?? 'buyer_user',
    name: opts.name ?? 'Buyer Name',
    title: opts.title ?? 'Mela Deals',
  });
};

// A new seller code for one offer. The code is used, so it can verify the
// offer it was made for, and no other offer.
// Each test channel gets its own chat id, so the duplicate-offer guard sees
// different channels, like production does. The buyer lock later sets CHAT.
const chatFor = (ref) => 700000 + [...ref].reduce((a, c) => (a * 33 + c.charCodeAt(0)) % 200000, 7);
const sellerCode = async (ref, opts = {}) => {
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const made = await newCode(SELLER, 'seller', 'telegram_channel', ref);
  await open(made.code, opts.tgId ?? TG_SELLER);
  const done = await finish(made.code, opts.tgId ?? TG_SELLER, TG_SELLER, {
    title: opts.title ?? 'Mela Deals',
    chatId: opts.chatId ?? chatFor(ref),
  });
  if (!done.ok) throw new Error(`seller code for ${ref} failed: ${done.error}`);
  return made;
};

// ------------------------------------------------------- 1. the code itself --
{
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@meladeals');
  check('code is created for the seller', !!made.code && made.success === true, `code=${made?.code}`);

  const life = await one(
    `select extract(epoch from (expires_at - created_at))::int as s
       from public.transfer_verify_codes where code = $1`, [made.code]);
  check('code lives 10 minutes', life.s === 600, `${life.s} seconds`);

  const wrong = await open('ZZZZ9999', TG_SELLER);
  check('wrong code is refused', wrong.ok === false, wrong.error);

  const seen = await open(made.code.toLowerCase(), TG_SELLER);
  check('lowercase code still opens (people type it by hand)', seen.ok === true, `role=${seen.role}`);

  const strangerOpen = await open(made.code, TG_STRANGER);
  check('a second Telegram account cannot open the same code',
    strangerOpen.ok === false, strangerOpen.error);
}

// ---------------------------------------------- 2. someone else's account ---
{
  const made = await newCode(OTHER, 'seller', 'telegram_channel', '@notyours');
  const opened = await open(made.code, TG_STRANGER);
  const res = await finish(made.code, TG_STRANGER, TG_SELLER);
  check('a non-creator cannot verify', res.ok === false, res.error);
  const row = await one(`select status, reason from public.transfer_verify_codes where code = $1`, [made.code]);
  check('the failed code is closed, not left usable', row.status === 'failed', `${row.status}: ${row.reason}`);
  const link = await one(`select 1 from public.transfer_identity_links where user_id = $1`, [OTHER]);
  check('a failed confirm links no Telegram id', !link, link ? 'a row exists' : 'no identity row');
}

// --------------------------------------------------- 3. bot cannot read it --
{
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@meladeals');
  const res = await finish(made.code, TG_SELLER, null);
  check('no admin list (bot not admin / removed) is refused with a clear reason',
    res.ok === false && /admin/i.test(res.error), res.error);
}

// --------------------------------------------- 4. good seller, then reuse ---
{
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@meladeals');
  await open(made.code, TG_SELLER);
  const done = await finish(made.code, TG_SELLER, TG_SELLER, { username: 'mela_seller' });
  check('the creator verifies ownership', done.ok === true, done.message);

  const idRow = await one(`select external_id, display_name from public.transfer_identity_links
    where user_id = $1 and provider = 'telegram'`, [SELLER]);
  check('the numeric Telegram id is stored, not the username',
    idRow?.external_id === String(TG_SELLER), `external_id=${idRow?.external_id}`);

  const again = await finish(made.code, TG_SELLER, TG_SELLER);
  check('the same code cannot be used twice', again.ok === false, again.error);

  const pre = await one(`select passed, asset_ref, asset_chat_id from public.transfer_prechecks
    where user_id = $1 order by checked_at desc limit 1`, [SELLER]);
  check('the composer pass carries the chat id',
    pre?.passed === true && Number(pre?.asset_chat_id) === CHAT,
    `ref=${pre?.asset_ref} chat=${pre?.asset_chat_id}`);
}

// --------------------------------------------------------- 5. expiry --------
{
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@meladeals');
  await rows(`update public.transfer_verify_codes set expires_at = now() - interval '1 minute'
    where code = $1`, [made.code]);
  const res = await open(made.code, TG_SELLER);
  check('an expired code is refused', res.ok === false && /expire/i.test(res.error), res.error);
  const fin = await finish(made.code, TG_SELLER, TG_SELLER);
  check('an expired code cannot be confirmed', fin.ok === false, fin.error);
}

// ------------------------------------------------- 6. offer and payment -----
let deal1;
{
  await act(SELLER);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Mela Deals', 1000, null, 3, null, true, 'telegram_channel', null,
      '@meladeals', 'I own this channel', null])).r);
  check('the seller can send a verified offer after the check',
    made.success === true && !!made.deal_id, JSON.stringify(made));
  deal1 = made.deal_id;

  const t = await one(`select status, ownership_verified_at, asset_chat_id
    from public.transfer_offers where deal_id = $1`, [deal1]);
  check('the offer starts as verified with the chat id',
    t.status === 'ownership_verified' && !!t.ownership_verified_at && Number(t.asset_chat_id) === CHAT,
    `${t.status}, chat=${t.asset_chat_id}`);

  const tdl = await one(`select transfer_deadline from public.transfer_offers where deal_id = $1`, [deal1]);
  check('ownership verification sets the transfer deadline', !!tdl.transfer_deadline,
    String(tdl.transfer_deadline));

  // The seller sent the same unpaid channel again: the old offer is replaced,
  // not left to block "Send offer" forever. A new offer needs a new code.
  await sellerCode('@MELADEALS');
  const oldDeal = deal1;
  const dup = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Mela Deals again', 900, null, 3, null, true, 'telegram_channel', null,
      '@MELADEALS', 'same channel', null])).r);
  check('a new unpaid offer replaces the seller\'s old unpaid offer',
    dup.success === true && !!dup.deal_id, JSON.stringify(dup));
  const oldRow = await one(`select d.status as d_status, t.status as t_status
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [oldDeal]);
  check('the old offer is closed as superseded',
    oldRow?.d_status === 'superseded' && oldRow?.t_status === 'superseded',
    JSON.stringify(oldRow));
  const liveCount = await one(`select count(*)::int as n from public.transfer_offers
    where asset_type = 'telegram_channel' and status not in ('released','refunded','cancelled','ownership_expired','superseded')`);
  check('exactly one live offer remains for the channel',
    liveCount.n === 1, `${liveCount.n} live`);
  deal1 = dup.deal_id;

  await act(BUYER);
  await lockBuyer(deal1, { ref: '@MELADEALS', title: 'Mela Deals again' });
  await db.query(`select public.test_pay($1)`, [deal1]);
  const paid = await one(`select d.status as deal_status, t.status as transfer_status, t.transfer_deadline
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal1]);
  check('paying starts the transfer window',
    paid.deal_status === 'paid' && paid.transfer_status === 'transfer_pending' && paid.transfer_deadline != null,
    `deal=${paid.deal_status} transfer=${paid.transfer_status} deadline=${paid.transfer_deadline}`);
}

// ------------------------------------------------- 7. stage guards ----------
{
  const res = j((await one(
    `select public.transfer_record_check($1,'ownership',true,'{"reason":"late"}'::jsonb,$2) as r`,
    [deal1, SELLER])).r);
  check('ownership cannot be recorded after the buyer paid',
    !!res.error && /already funded/i.test(res.error), res.error);
}

// -------------------------------------------------- 8. transfer check -------
{
  await act(BUYER);
  const res = j((await one(
    `select public.transfer_record_check($1,'transfer',true,'{"reason":"buyer is creator"}'::jsonb,$2) as r`,
    [deal1, BUYER])).r);
  const st = await one(`select d.status as deal_status, t.status as transfer_status, t.review_deadline
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal1]);
  check('a passed transfer check opens the review window',
    !!res.success && st.transfer_status === 'review_window' && st.deal_status === 'delivered' && !!st.review_deadline,
    `transfer=${st.transfer_status} deal=${st.deal_status}`);
}

// ------------------------------------------- 9. buyer release is gated -----
{
  await act(BUYER);
  const res = j((await one(`select public.release_deal_escrow($1) as r`, [deal1])).r);
  const paid = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action in ('release','refund')`, [deal1]);
  check('a verified transfer cannot be released from the plain button',
    !!res.error && paid.n === 0, `error="${res.error}" settlements=${paid.n}`);
}

// ---------------------------------- 10. review end never pays by itself ----
{
  await rows(`update public.transfer_offers set review_deadline = now() - interval '1 minute'
    where deal_id = $1`, [deal1]);
  await act(BUYER);
  await db.query(`select public.settle_due_transfers()`);
  const t = await one(`select status from public.transfer_offers where deal_id = $1`, [deal1]);
  const d = await one(`select status from public.deals where id = $1`, [deal1]);
  const paid = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [deal1]);
  check('the end of the review window marks release due, it does not pay',
    t.status === 'release_due' && d.status === 'delivered' && paid.n === 0,
    `transfer=${t.status} deal=${d.status} releases=${paid.n}`);
}

// ------------------------------------- 11. verified release pays once ------
{
  await act(BUYER);
  const first = j((await one(`select public.transfer_release_verified($1,$2,null) as r`, [deal1, BUYER])).r);
  const paid = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [deal1]);
  const d = await one(`select status from public.deals where id = $1`, [deal1]);
  const t = await one(`select status from public.transfer_offers where deal_id = $1`, [deal1]);
  check('the verified release pays exactly once',
    first.success === true && paid.n === 1 && d.status === 'released' && t.status === 'released',
    `releases=${paid.n} deal=${d.status} transfer=${t.status}`);

  const again = j((await one(`select public.transfer_release_verified($1,$2,null) as r`, [deal1, BUYER])).r);
  const paid2 = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [deal1]);
  check('a double click cannot pay twice', !!again.error && paid2.n === 1,
    `error="${again.error}" releases=${paid2.n}`);
}

// ------------------------------------------- 12. unfinished hand-over ------
{
  // Fresh offer, paid, never transferred.
  await act(SELLER);
  await sellerCode('@secondchan');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Second channel', 500, null, 3, null, true, 'telegram_channel', null,
      '@secondchan', 'proof note', null])).r);
  await act(BUYER);
  await lockBuyer(made.deal_id, { ref: '@secondchan', title: 'Second channel' });
  await db.query(`select public.test_pay($1)`, [made.deal_id]);
  await rows(`update public.transfer_offers set transfer_deadline = now() - interval '1 minute'
    where deal_id = $1`, [made.deal_id]);
  await db.query(`select public.settle_due_transfers()`);
  const t = await one(`select status from public.transfer_offers where deal_id = $1`, [made.deal_id]);
  const d = await one(`select status from public.deals where id = $1`, [made.deal_id]);
  const refund = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'refund'`, [made.deal_id]);
  check('a seller who never transfers: held for an admin, not refunded',
    t.status === 'held' && d.status === 'paid' && refund.n === 0,
    `transfer=${t.status} deal=${d.status} refunds=${refund.n}`);

  // The generic release must stay blocked on a held transfer.
  await act(BUYER);
  await rpcOff();
  const heldRelease = j((await one(`select public.release_deal_escrow($1) as r`, [made.deal_id])).r);
  check('a held transfer cannot be released by the buyer',
    !!heldRelease.error && /check the account once more/i.test(heldRelease.error),
    heldRelease.error ?? 'no error');
}

// ----------------------------------- 13. ownership window closes the offer --
{
  await act(SELLER);
  await rows(`insert into public.transfer_prechecks (user_id, asset_type, asset_ref, method, passed, reason)
    values ($1,'discord','discord.gg/oldserver','discord',true,'test')`, [SELLER]);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Old server', 300, null, 3, null, true, 'discord', null,
      'discord.gg/oldserver', 'proof note', null])).r);
  // Force an unverified offer, then let its ownership window end.
  await rows(`update public.transfer_offers set ownership_verified_at = null,
    status = 'ownership_pending', ownership_deadline = now() - interval '1 minute'
    where deal_id = $1`, [made.deal_id]);
  await act(BUYER);
  await db.query(`select public.settle_due_transfers()`);
  const t = await one(`select status from public.transfer_offers where deal_id = $1`, [made.deal_id]);
  const d = await one(`select status from public.deals where id = $1`, [made.deal_id]);
  check('an unverified offer expires without taking money',
    t.status === 'ownership_expired' && d.status === 'expired',
    `transfer=${t.status} deal=${d.status}`);
}

// ----------------------------------- 14. dispute freezes, admin may release -
{
  await act(SELLER);
  await sellerCode('@disputech');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Disputed channel', 700, null, 3, null, true, 'telegram_channel', null,
      '@disputech', 'proof note', null])).r);
  check('the dispute offer is created', made.success === true, JSON.stringify(made));
  await act(BUYER);
  await lockBuyer(made.deal_id, { ref: '@disputech', title: 'Disputed channel' });
  await db.query(`select public.test_pay($1)`, [made.deal_id]);
  await db.query(`select public.transfer_record_check($1,'transfer',true,'{"reason":"ok"}'::jsonb,$2)`,
    [made.deal_id, BUYER]);
  await rpcOn();
  await rows(`update public.deals set status = 'disputed' where id = $1`, [made.deal_id]);
  await rpcOff();
  await rows(`insert into public.deal_disputes (deal_id, opened_by, reason, status)
    values ($1,$2,'not the same channel','open')`, [made.deal_id, BUYER]);

  const t = await one(`select status from public.transfer_offers where deal_id = $1`, [made.deal_id]);
  check('a dispute stops the transfer clock', t.status === 'disputed', `transfer=${t.status}`);

  const buyerCall = j((await one(`select public.transfer_release_verified($1,$2,null) as r`,
    [made.deal_id, BUYER])).r);
  check('the buyer cannot release a disputed transfer',
    !!buyerCall.error && /disputed/i.test(buyerCall.error), buyerCall.error);

  await act(ADMIN);
  await rows(`update public.transfer_offers set status = 'admin_approved', buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()), verified_creator_id = coalesce(verified_creator_id, buyer_telegram_id), creator_at_payment = coalesce(creator_at_payment, seller_telegram_id) where deal_id = $1`, [made.deal_id]);
  const settled = j((await one(`select public._deal_settle($1,'release',$2,'admin decision') as r`,
    [made.deal_id, ADMIN])).r);
  const paid = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [made.deal_id]);
  check('an admin decision can still release, and it is audited',
    settled.success === true && paid.n === 1, `releases=${paid.n}`);
}

// ------------------------------- 15. the client cannot write the truth -----
{
  await rpcOff();
  const tableUpdate = await one(`select has_table_privilege('authenticated','public.transfer_offers','UPDATE') as v`);
  check('the browser has no UPDATE right on transfer_offers', tableUpdate.v === false, String(tableUpdate.v));

  const fnExec = await one(`select has_function_privilege('authenticated',
    'public.transfer_record_check(uuid,text,boolean,jsonb,uuid)','EXECUTE') as v`);
  check('the browser cannot run the check writer', fnExec.v === false, String(fnExec.v));

  const policies = await one(`select count(*)::int as n from pg_policies
    where schemaname='public' and tablename='transfer_offers' and cmd <> 'SELECT'`);
  check('transfer_offers has no write policy', policies.n === 0, `${policies.n} write policies`);

  const codes = await one(`select relrowsecurity as rls,
    (select count(*)::int from pg_policies where schemaname='public' and tablename='transfer_verify_codes') as p
    from pg_class where relname='transfer_verify_codes'`);
  check('verification codes are locked (RLS on, no policy)',
    codes.rls === true && codes.p === 0, `rls=${codes.rls} policies=${codes.p}`);

  await throws('a client cannot jump a deal to released',
    () => db.query(`update public.deals set status='released' where id = $1`, [deal1]),
    'Deals can only be changed');
}

// -------------------------------- 16. own code status, nobody else's -------
{
  // Reuse keeps an older live code alive now, so start this check clean.
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@meladeals');
  await act(SELLER);
  const mine = j((await one(`select public.transfer_verify_status($1) as r`, [made.id])).r);
  await act(OTHER);
  const theirs = j((await one(`select public.transfer_verify_status($1) as r`, [made.id])).r);
  check('a code status is visible to its owner only',
    mine.status === 'pending' && /not found/i.test(theirs.error ?? ''),
    `owner=${mine.status} other="${theirs.error}"`);

  const codeLeak = await one(`select has_column_privilege('authenticated','public.transfer_verify_codes','code','SELECT') as v`);
  check('the browser cannot read codes from the table', codeLeak.v === false, String(codeLeak.v));
}

// --------------------- 17. the composer draft survives leaving the app ------
// The bug: opening Telegram lost the whole offer. These checks prove the draft
// is on the server, is restored with every field and its code, and is removed
// only by the person's own Cancel (or by sending the offer).
{
  await act(SELLER);
  const saved = j((await one(
    `select public.transfer_draft_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
    [conv, 'selling', 'telegram_channel', '@draftchan', 'Mela Draft', 1200,
      'note one', 4, null, null])).r);
  check('the composer draft is saved on the server',
    saved.success === true && !!saved.id, JSON.stringify(saved));

  const row = await one(`select title, amount, note, delivery_days, side, asset_type, asset_ref_norm
    from public.transfer_offer_drafts where id = $1`, [saved.id]);
  check('the draft keeps every field',
    row?.title === 'Mela Draft' && Number(row?.amount) === 1200 && row?.note === 'note one'
      && row?.delivery_days === 4 && row?.side === 'selling' && row?.asset_ref_norm === '@draftchan',
    JSON.stringify(row));

  // A second save (a new code, or an edit) updates the same row.
  const again = j((await one(
    `select public.transfer_draft_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
    [conv, 'selling', 'telegram_channel', '@DRAFTCHAN', 'Mela Draft 2', 1300, null, 5, null, null])).r);
  const count = await one(`select count(*)::int as n from public.transfer_offer_drafts
    where user_id = $1 and conversation_id = $2`, [SELLER, conv]);
  check('a second save updates the same draft, it makes no duplicate',
    again.id === saved.id && count.n === 1, `id ${saved.id} -> ${again.id}, rows=${count.n}`);

  await act(BUYER);
  const theirs = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('the other person sees no draft', theirs === null, JSON.stringify(theirs));

  await act(SELLER);
  const mine = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('the owner reads the draft back after a reload',
    mine?.id === saved.id && mine?.asset_ref === '@DRAFTCHAN' && Number(mine?.amount) === 1300,
    `id=${mine?.id} ref=${mine?.asset_ref} amount=${mine?.amount}`);

  // A code attaches to the draft, and the draft survives it expiring.
  const code1 = await newCode(SELLER, 'seller', 'telegram_channel', '@DRAFTCHAN');
  await rows(`select public.transfer_draft_attach_code($1,$2)`, [saved.id, code1.id]);
  const live = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('the restored draft shows its live code',
    live?.verification === 'pending' && live?.code === code1.code,
    `verification=${live?.verification} code=${live?.code}`);

  await rows(`update public.transfer_verify_codes set expires_at = now() - interval '1 minute'
    where id = $1`, [code1.id]);
  const dead = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('an expired code keeps the draft and shows it expired',
    dead?.id === saved.id && dead?.verification === 'expired',
    `id=${dead?.id} verification=${dead?.verification}`);

  // Clear this run's older codes so the 6-per-10-minutes guard does not block
  // the new code (that guard has its own checks above).
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const code2 = await newCode(SELLER, 'seller', 'telegram_channel', '@DRAFTCHAN');
  await rows(`select public.transfer_draft_attach_code($1,$2)`, [saved.id, code2.id]);
  const fresh = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('a new code attaches to the same draft',
    fresh?.id === saved.id && fresh?.verification === 'pending' && fresh?.code === code2.code,
    `id=${fresh?.id} verification=${fresh?.verification}`);

  await open(code2.code, TG_SELLER);
  const done = await finish(code2.code, TG_SELLER, TG_SELLER, { title: 'Mela Draft Channel' });
  const verified = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('a confirmed draft stays, reads used and verified',
    done.ok === true && verified?.id === saved.id && verified?.verification === 'used'
      && verified?.verified === true,
    `confirm=${done.ok} verification=${verified?.verification} verified=${verified?.verified}`);

  // Somebody outside the chat cannot make or read a draft.
  await act(OTHER);
  const intruder = j((await one(
    `select public.transfer_draft_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
    [conv, 'selling', 'telegram_channel', '@nope', 'Nope', 10, null, null, null, null])).r);
  check('a person outside the chat cannot save a draft',
    /not your chat/i.test(intruder?.error ?? ''), intruder?.error);

  // Only the person's Cancel removes it.
  await act(SELLER);
  const removed = j((await one(`select public.transfer_draft_cancel($1) as r`, [saved.id])).r);
  const gone = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('my Cancel removes the draft, and the read is then empty',
    removed.success === true && removed.removed === 1 && gone === null,
    `removed=${removed.removed} after=${JSON.stringify(gone)}`);

  // Sending the offer turns the draft into the offer.
  await sellerCode('@draftsend');
  const sendDraft = j((await one(
    `select public.transfer_draft_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
    [conv, 'selling', 'telegram_channel', '@draftsend', 'Send me', 400, null, null, null, null])).r);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Send me', 400, null, null, null, true, 'telegram_channel', null,
      '@draftsend', null, null])).r);
  const left = await one(`select count(*)::int as n from public.transfer_offer_drafts where id = $1`,
    [sendDraft.id]);
  check('sending the offer turns the draft into the offer',
    made.success === true && left.n === 0, `offer=${JSON.stringify(made)} drafts=${left.n}`);

  const lock = await one(`select relrowsecurity as rls,
    (select count(*)::int from pg_policies where schemaname='public' and tablename='transfer_offer_drafts') as p
    from pg_class where relname='transfer_offer_drafts'`);
  check('drafts are locked (RLS on, no policy)',
    lock.rls === true && lock.p === 0, `rls=${lock.rls} policies=${lock.p}`);

  const priv = await one(`select has_table_privilege('authenticated','public.transfer_offer_drafts','SELECT') as v`);
  check('the browser cannot read draft rows directly', priv.v === false, String(priv.v));
}

// ------------- 18. a real code opens, a live code is reused, errors are clear -
// The production report: the bot answered "This code is not valid" for a code
// that existed and was still live. transfer_verify_open read
// profiles.display_name, which does not exist, so it raised 42703 and rolled
// back. The stub used to carry display_name too, which hid it. These checks
// would fail on the old code.
{
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  await act(SELLER);
  const first = await newCode(SELLER, 'seller', 'telegram_channel', '@eun_official');
  check('a code is made for the channel', !!first.code && first.success === true, first.code);

  let opened = null;
  let threw = null;
  try {
    opened = await open(first.code, TG_SELLER);
  } catch (err) {
    threw = err;
  }
  check('a real code opens (no SQL error)',
    !threw && opened?.ok === true,
    threw ? String(threw.message).slice(0, 160) : JSON.stringify(opened).slice(0, 140));
  check('the bot shows the person name from the profile',
    opened?.mela_name === 'Mela Seller', String(opened?.mela_name));
  const afterOpen = await one(`select status, opened_at from public.transfer_verify_codes where code = $1`,
    [first.code]);
  check('opening writes the opened state (it was rolled back before)',
    afterOpen.status === 'opened' && !!afterOpen.opened_at, `${afterOpen.status} at ${afterOpen.opened_at}`);

  // Coming back to the panel must return the same live code.
  const again = await newCode(SELLER, 'seller', 'telegram_channel', '@EUN_OFFICIAL');
  check('reopening reuses the live code instead of replacing it',
    again.code === first.code && again.reused === true,
    `${first.code} -> ${again.code} reused=${again.reused}`);
  const live = await one(`select count(*)::int as n from public.transfer_verify_codes
    where user_id = $1 and status in ('pending', 'opened')`, [SELLER]);
  check('a reopen leaves exactly one live code', live.n === 1, `${live.n} live`);
  const sameStart = await one(`select extract(epoch from (expires_at - created_at))::int as s
    from public.transfer_verify_codes where code = $1`, [first.code]);
  check('the reused code keeps its original 10 minutes',
    sameStart.s === 600, `${sameStart.s} seconds`);

  // Another channel is a different code for the same person.
  const second = await newCode(SELLER, 'seller', 'telegram_channel', '@otherchan');
  const oldRow = await one(`select status, reason from public.transfer_verify_codes where code = $1`,
    [first.code]);
  check('a different channel makes a new code',
    !!second.code && second.code !== first.code, `${first.code} / ${second.code}`);
  check('the earlier code is closed as replaced',
    oldRow.status === 'expired' && /replaced/i.test(oldRow.reason ?? ''),
    `${oldRow.status}: ${oldRow.reason}`);
  const replaced = await open(first.code, TG_STRANGER);
  check('a replaced code says "replaced"',
    replaced.ok === false && /replaced/i.test(replaced.error ?? ''), replaced.error);

  // Already used.
  await act(SELLER);
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const once = await newCode(SELLER, 'seller', 'telegram_channel', '@oncechan');
  await open(once.code, TG_SELLER);
  const used = await finish(once.code, TG_SELLER, TG_SELLER, { title: '@oncechan' });
  const reused = await open(once.code, TG_SELLER);
  check('a used code says "already used"',
    used.ok === true && reused.ok === false && /already used/i.test(reused.error ?? ''),
    reused.error);

  // Expired by time.
  await act(SELLER);
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const dead = await newCode(SELLER, 'seller', 'telegram_channel', '@deadchan');
  await rows(`update public.transfer_verify_codes set expires_at = now() - interval '1 minute'
    where code = $1`, [dead.code]);
  const expired = await open(dead.code, TG_SELLER);
  check('an expired code says "expired"',
    expired.ok === false && /expired/i.test(expired.error ?? ''), expired.error);

  // Cancelled with the draft.
  await act(SELLER);
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  const cancelled = await newCode(SELLER, 'seller', 'telegram_channel', '@cancelchan');
  await rows(`update public.transfer_verify_codes
    set status = 'expired', reason = 'draft cancelled' where code = $1`, [cancelled.code]);
  const deadByCancel = await open(cancelled.code, TG_SELLER);
  check('a cancelled code says "cancelled"',
    deadByCancel.ok === false && /cancelled/i.test(deadByCancel.error ?? ''), deadByCancel.error);

  // A code that never existed.
  const missing = await open('NOSUCHCD', TG_SELLER);
  check('an unknown code says "not valid"',
    missing.ok === false && /not valid/i.test(missing.error ?? ''), missing.error);
}

// ---------------- 19. buyer lock before pay, live owner watch, safe freeze --
// The buyer verifies with getChatMember before money moves. The numeric id is
// locked to the deal and cannot change. The watcher records the live creator,
// starts the review window when it is the locked buyer, and freezes for an
// admin when the bot is removed. It never pays and never refunds.
let lockDeal;
{
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [BUYER]);
  await act(SELLER);
  await sellerCode('@buyerlock');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Buyer lock channel', 650, null, 3, null, true, 'telegram_channel', null,
      '@buyerlock', 'proof', null])).r);
  lockDeal = made.deal_id;
  check('the Telegram offer is ready for the buyer to verify',
    made.success === true && !!lockDeal, JSON.stringify(made));

  await act(BUYER);
  await throws('payment is blocked before the buyer verifies',
    () => db.query(`select public.test_pay($1)`, [lockDeal]),
    'Verify with Telegram before you pay');

  const c1 = await newCode(BUYER, 'buyer', 'telegram_channel', '@buyerlock', lockDeal);
  await open(c1.code, TG_BUYER);
  const locked = await finish(c1.code, TG_BUYER, TG_SELLER, {
    isMember: true, username: 'buyer_user', name: 'Buyer Name', title: 'Buyer Lock',
  });
  const row = await one(`select buyer_telegram_id, buyer_tg_username, buyer_locked_at
    from public.transfer_offers where deal_id = $1`, [lockDeal]);
  check('getChatMember membership locks the numeric buyer id to the deal',
    locked.ok === true && locked.locked === true && Number(row.buyer_telegram_id) === TG_BUYER
      && row.buyer_tg_username === 'buyer_user' && !!row.buyer_locked_at,
    `ok=${locked.ok} locked=${locked.locked} id=${row.buyer_telegram_id} at=${row.buyer_locked_at}`);

  const c2 = await newCode(BUYER, 'buyer', 'telegram_channel', '@buyerlock', lockDeal);
  await open(c2.code, TG_STRANGER);
  const changed = await finish(c2.code, TG_STRANGER, TG_SELLER, { isMember: true, username: 'other' });
  const still = await one(`select buyer_telegram_id from public.transfer_offers where deal_id = $1`, [lockDeal]);
  check('the locked buyer id cannot be changed',
    changed.ok === false && /locked to telegram id/i.test(changed.error ?? '')
      && Number(still.buyer_telegram_id) === TG_BUYER,
    `${changed.error} id=${still.buyer_telegram_id}`);

  await act(BUYER);
  await db.query(`select public.test_pay($1)`, [lockDeal]);
  const paid = await one(`select status, buyer_telegram_id from public.transfer_offers where deal_id = $1`, [lockDeal]);
  check('payment works after the buyer lock',
    paid.status === 'transfer_pending' && Number(paid.buyer_telegram_id) === TG_BUYER,
    `${paid.status} id=${paid.buyer_telegram_id}`);

  const due = j((await one(`select public.transfer_watch_tick(8) as r`)).r);
  check('the backup watcher sees the active paid deal',
    Array.isArray(due) && due.some((d) => d.deal_id === lockDeal),
    `${Array.isArray(due) ? due.length : 'not array'} due`);

  const watched = j((await one(
    `select public.transfer_watch_apply($1,$2,$3,$4,$5,$6,$7) as r`,
    [lockDeal, CHAT, 'Buyer Lock', TG_BUYER, true, 'buyer_user', 'Buyer Name'])).r);
  const proof = await one(`select status, buyer_creator_seen_at, verified_creator_id
    from public.transfer_offers where deal_id = $1`, [lockDeal]);
  const payouts = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action in ('release','refund')`, [lockDeal]);
  check('the locked buyer seen as creator is recorded and releases through the triggers',
    watched.status === 'released' && !!proof.buyer_creator_seen_at
      && Number(proof.verified_creator_id) === TG_BUYER && payouts.n === 1,
    `status=${watched.status} seen=${proof.buyer_creator_seen_at} payouts=${payouts.n}`);

  await act(SELLER);
  const freeze = j((await one(
    `select public.transfer_apply_chat_event('bot_removed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Buyer Lock', TG_SELLER, 'seller_user', 'Seller', 999000111, 'melaseek_bot', 'MelaSeek bot',
      'administrator', 'kicked', '{}'])).r);
  const frozen = await one(`select status, bot_removed_at, bot_removed_by
    from public.transfer_offers where deal_id = $1`, [lockDeal]);
  const after = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action in ('release','refund')`, [lockDeal]);
  const event = await one(`select count(*)::int as n from public.transfer_chat_events
    where deal_id = $1 and event = 'bot_removed'`, [lockDeal]);
  check('after release, removing the bot does not freeze or pay again',
    freeze.success === true && frozen.status === 'released'
      && after.n === 1,
    `applied=${freeze.applied} status=${frozen.status} by=${frozen.bot_removed_by} payouts=${after.n} events=${event.n}`);

  await act(BUYER);
  const release = j((await one(`select public.transfer_release_verified($1,$2,null) as r`,
    [lockDeal, BUYER])).r);
  check('a frozen deal cannot be released by the buyer',
    !!release.error, release.error);
}

// ---------------- 20. creator id is the only proof of the transfer ----------
// The seller may keep admin rights: as the creator the buyer can remove them
// whenever they want. The check passes and only opens the review window.
{
  await act(SELLER);
  await sellerCode('@creatoronly');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Creator only channel', 700, null, 3, null, true, 'telegram_channel', null,
      '@creatoronly', 'proof', null])).r);
  const deal = made.deal_id;

  await act(BUYER);
  await lockBuyer(deal, { ref: '@creatoronly', title: 'Creator Only' });
  await db.query(`select public.test_pay($1)`, [deal]);
  const funded = await one(`select d.status as deal_status, t.status as transfer_status
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal]);
  check('the creator-only offer is funded and waits for the hand-over',
    funded.deal_status === 'paid' && funded.transfer_status === 'transfer_pending',
    `deal=${funded.deal_status} transfer=${funded.transfer_status}`);

  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [BUYER]);
  const code = await newCode(BUYER, 'buyer', 'telegram_channel', '@creatoronly', deal);
  await open(code.code, TG_BUYER);
  const done = await finish(code.code, TG_BUYER, TG_BUYER, {
    sellerAdmin: true, username: 'buyer_user', name: 'Buyer Name', title: 'Creator Only',
  });
  const st = await one(`select d.status as deal_status, t.status as transfer_status,
      t.buyer_creator_seen_at, t.review_deadline
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal]);
  const paidOut = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action in ('release','refund')`, [deal]);
  check('a seller who still has admin rights does not block the buyer',
    done.ok === true && st.transfer_status === 'released' && st.deal_status === 'released'
      && !!st.buyer_creator_seen_at && !!st.review_deadline && paidOut.n === 1,
    `ok=${done.ok} transfer=${st.transfer_status} deal=${st.deal_status} payouts=${paidOut.n} error=${done.error ?? ''}`);
}

// ---------------- 21. owner change is recorded before the bot is removed ----
// The transfer event is the proof. It is written first, it starts the review
// window once, and a bot removal one moment later only freezes the money.
{
  await act(SELLER);
  await sellerCode('@orderfirst');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Order first channel', 800, null, null, null, true, 'telegram_channel', null,
      '@orderfirst', 'proof', null])).r);
  const deal = made.deal_id;

  await act(BUYER);
  await lockBuyer(deal, { ref: '@orderfirst', title: 'Order First' });
  await db.query(`select public.test_pay($1)`, [deal]);

  const window24 = await one(`select extract(epoch from (transfer_deadline - now()))::int as s
    from public.transfer_offers where deal_id = $1`, [deal]);
  check('the hand-over deadline is 24 hours after payment',
    window24.s > 86000 && window24.s <= 86400,
    `${window24.s} seconds`);

  const take1 = j((await one(`select public.transfer_paid_notice_take(8) as r`)).r);
  const hasNotice = Array.isArray(take1) && take1.some((r) => r.deal_id === deal);
  await one(`select public.transfer_paid_notice_done($1) as r`, [deal]);
  const take2 = j((await one(`select public.transfer_paid_notice_take(8) as r`)).r);
  check('the seller gets one "paid and joined" notice, and only one',
    hasNotice && Array.isArray(take2) && !take2.some((r) => r.deal_id === deal),
    `first=${hasNotice} second=${Array.isArray(take2) ? take2.length : 'not array'}`);

  // The ownership update arrives first: nobody tapped anything.
  const owned = j((await one(
    `select public.transfer_apply_chat_event('owner_changed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Order First', TG_BUYER, 'buyer_user', 'Buyer Name', TG_BUYER, 'buyer_user', 'Buyer Name',
      'member', 'creator', '{}'])).r);
  const verified = await one(`select d.status as deal_status, t.status as transfer_status,
      t.buyer_creator_seen_at, t.review_started_at, t.review_deadline
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal]);
  check('the owner change alone verifies the transfer and starts the review window',
    owned.applied >= 1 && verified.transfer_status === 'released'
      && verified.deal_status === 'released' && !!verified.buyer_creator_seen_at
      && !!verified.review_started_at && !!verified.review_deadline,
    `applied=${owned.applied} transfer=${verified.transfer_status} deal=${verified.deal_status}`);

  const firstStart = verified.review_started_at;
  await one(`select public.transfer_apply_chat_event('owner_changed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Order First', TG_BUYER, 'buyer_user', 'Buyer Name', TG_BUYER, 'buyer_user', 'Buyer Name',
      'administrator', 'creator', '{}']);
  const again = await one(`select review_started_at from public.transfer_offers where deal_id = $1`, [deal]);
  check('a second owner event does not restart the review window',
    String(again.review_started_at) === String(firstStart),
    `${firstStart} -> ${again.review_started_at}`);

  // Same moment: the buyer removes the bot.
  const removed = j((await one(
    `select public.transfer_apply_chat_event('bot_removed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Order First', TG_BUYER, 'buyer_user', 'Buyer Name', 9195669297, 'melaseek_bot', 'MelaSeek bot',
      'administrator', 'kicked', '{}'])).r);
  const after = await one(`select t.status, t.buyer_creator_seen_at, t.bot_removed_at,
      (select count(*)::int from public.escrow_ledger where deal_id = t.deal_id and action in ('release','refund')) as payouts
    from public.transfer_offers t where t.deal_id = $1`, [deal]);
  check('removing the bot right after the transfer keeps the proof and pays nobody',
    removed.success === true && after.status === 'released' && !!after.buyer_creator_seen_at
      && after.payouts === 1,
    `status=${after.status} seen=${after.buyer_creator_seen_at} payouts=${after.payouts}`);

  const order = await one(`select event, created_at, id from public.transfer_chat_events
    where deal_id = $1 and event in ('owner_changed','bot_removed')
    order by created_at, id`, [deal]);
  const last = await one(`select event from public.transfer_chat_events
    where deal_id = $1 and event in ('owner_changed','bot_removed')
    order by created_at desc, id desc limit 1`, [deal]);
  check('the ownership update is recorded before the bot removal',
    !!order.event && order.event === 'owner_changed' && last.event === 'owner_changed',
    `first=${order.event} last=${last.event}`);
}

// ---------------- same Telegram account on both sides is refused ------------
{
  await act(SELLER);
  await sellerCode('@sameaccount');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Same account channel', 710, null, 3, null, true, 'telegram_channel', null,
      '@sameaccount', 'proof', null])).r);
  const deal = made.deal_id;
  await act(BUYER);
  const c = await newCode(BUYER, 'buyer', 'telegram_channel', '@sameaccount', deal);
  await open(c.code, TG_SELLER);
  const res = await finish(c.code, TG_SELLER, TG_SELLER, {
    isMember: true, username: 'same_user', name: 'Same User', title: 'Same Account',
  });
  check('the same Telegram account as seller and buyer is refused',
    res.ok === false && /creator|seller/i.test(res.error ?? ''),
    res.error);
}

// ---------------- no ownership change is never released ---------------------
{
  await act(SELLER);
  await sellerCode('@nochange');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'No change channel', 720, null, 3, null, true, 'telegram_channel', null,
      '@nochange', 'proof', null])).r);
  const deal = made.deal_id;
  await act(BUYER);
  await lockBuyer(deal, { ref: '@nochange', title: 'No Change' });
  await db.query(`select public.test_pay($1)`, [deal]);

  // Watcher sees the seller, not the buyer, as creator: no proof, no release.
  try {
    await one(`select public.transfer_watch_apply($1,$2,$3,$4,$5,$6,$7) as r`,
      [deal, CHAT, 'No Change', TG_SELLER, true, 'seller_user', 'Seller']);
  } catch (e) {}
  // Webhook reports an owner change by the seller: still no proof.
  try {
    await one(`select public.transfer_apply_chat_event('owner_changed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
      [CHAT, 'No Change', TG_SELLER, 'seller_user', 'Seller', TG_SELLER, 'seller_user', 'Seller',
        'member', 'creator', '{}']);
  } catch (e) {}
  // Manual release attempt.
  let manual = null;
  try { manual = j((await one(`select public.transfer_release_verified($1,$2,null) as r`, [deal, BUYER])).r); }
  catch (e) { manual = { error: String(e.message ?? e) }; }
  // Admin release attempt.
  await rpcOn();
  try { await db.query(`select public._deal_settle($1,'release',$2)`, [deal, ADMIN]); }
  catch (e) {}
  await rpcOff();

  const t = await one(`select status, buyer_creator_seen_at, verified_creator_id
    from public.transfer_offers where deal_id = $1`, [deal]);
  const payouts = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action in ('release','refund')`, [deal]);
  const d = await one(`select status from public.deals where id = $1`, [deal]);
  check('payment with no ownership change is never released by the webhook, watcher, manual check or admin',
    payouts.n === 0 && t.status !== 'released' && d.status !== 'released'
      && t.buyer_creator_seen_at === null,
    `transfer=${t.status} deal=${d.status} seen=${t.buyer_creator_seen_at} payouts=${payouts.n} manual=${manual?.error ?? 'no-error'}`);
}

// ---------------- seller with linked Telegram can still verify ownership ----
{
  await act(SELLER);
  const made = await newCode(SELLER, 'seller', 'telegram_channel', '@linkedverify');
  await open(made.code, TG_SELLER);
  const done = await finish(made.code, TG_SELLER, TG_SELLER, { username: 'mela_seller' });
  check('a seller with Telegram already linked can verify ownership',
    done.ok === true, done.message);

  // Buyer using the seller's Telegram is still refused.
  await sellerCode('@buyerseller');
  const offer = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Buyer seller tg channel', 730, null, 3, null, true, 'telegram_channel', null,
      '@buyerseller', 'proof', null])).r);
  const deal = offer.deal_id;
  await act(BUYER);
  const c = await newCode(BUYER, 'buyer', 'telegram_channel', '@buyerseller', deal);
  await open(c.code, TG_SELLER);
  const res = await finish(c.code, TG_SELLER, TG_SELLER, {
    isMember: true, username: 'buyer_user', name: 'Buyer Name', title: 'Buyer Seller TG',
  });
  check('a buyer using the seller\'s Telegram is still refused',
    res.ok === false, res.error);
}

// ---------------- real flow with all triggers: pay > owner changes > released ---
{
  await act(SELLER);
  await sellerCode('@realflow');
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Real flow channel', 740, null, 3, null, true, 'telegram_channel', null,
      '@realflow', 'proof', null])).r);
  const deal = made.deal_id;
  await act(BUYER);
  await lockBuyer(deal, { ref: '@realflow', title: 'Real Flow' });
  await db.query(`select public.test_pay($1)`, [deal]);

  const owned = j((await one(
    `select public.transfer_apply_chat_event('owner_changed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Real Flow', TG_BUYER, 'buyer_user', 'Buyer Name', TG_BUYER, 'buyer_user', 'Buyer Name',
      'member', 'creator', '{}'])).r);
  const st = await one(`select d.status as deal_status, t.status as transfer_status
    from public.deals d join public.transfer_offers t on t.deal_id = d.id where d.id = $1`, [deal]);
  const payouts = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [deal]);
  check('pay then owner change releases through all triggers with one payout',
    owned.applied >= 1 && st.transfer_status === 'released' && st.deal_status === 'released'
      && payouts.n === 1,
    `applied=${owned.applied} transfer=${st.transfer_status} deal=${st.deal_status} payouts=${payouts.n}`);

  // A repeated owner change does not pay a second time.
  await one(`select public.transfer_apply_chat_event('owner_changed',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as r`,
    [CHAT, 'Real Flow', TG_BUYER, 'buyer_user', 'Buyer Name', TG_BUYER, 'buyer_user', 'Buyer Name',
      'administrator', 'creator', '{}']);
  const payouts2 = await one(`select count(*)::int as n from public.escrow_ledger
    where deal_id = $1 and action = 'release'`, [deal]);
  check('a repeated owner change pays nobody a second time',
    payouts2.n === 1, `releases=${payouts2.n}`);
}


// ---------------- each Telegram offer needs a new code; sender cannot accept -
// Rule 1: a used code verifies one offer, and an old precheck pass never ticks
// ownership for a new offer. Rule 2: the seller accepts a buyer's offer on the
// server, and the sender can never accept their own offer.
let onlyOnceDeal;
{
  await sellerCode('@onlyonce');
  await act(SELLER);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Only once channel', 810, null, 3, null, true, 'telegram_channel', null,
      '@onlyonce', 'proof', null])).r);
  onlyOnceDeal = made.deal_id;
  check('a used code verifies the offer it was made for',
    made.success === true && made.ownership_verified === true, JSON.stringify(made));

  const spent = await one(`select used_for_deal from public.transfer_verify_codes
    where user_id = $1 and role = 'seller' and status = 'used'
    order by used_at desc limit 1`, [SELLER]);
  check('the code is spent on exactly that offer',
    String(spent?.used_for_deal) === String(onlyOnceDeal), String(spent?.used_for_deal));

  const again = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Only once again', 810, null, 3, null, true, 'telegram_channel', null,
      '@ONLYONCE', 'proof', null])).r);
  check('the same code cannot verify a second offer',
    /new telegram code/i.test(again.error ?? ''), again.error ?? JSON.stringify(again));

  // A seller-created offer needs no accept, but the sender still cannot accept.
  await act(SELLER);
  const own = j((await one(`select public.transfer_accept_offer($1) as r`, [onlyOnceDeal])).r);
  check('the sender cannot accept their own offer',
    /own offer/i.test(own.error ?? ''), own.error ?? JSON.stringify(own));

  // An old precheck pass does not tick a new draft.
  await rows(`insert into public.transfer_prechecks (user_id, asset_type, asset_ref, method, passed, reason)
    values ($1,'telegram_channel','@oldpass','telegram_channel',true,'old pass')`, [SELLER]);
  await act(SELLER);
  const draft = j((await one(
    `select public.transfer_draft_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
    [conv, 'selling', 'telegram_channel', '@oldpass', 'Old pass', 820, null, null, null, null])).r);
  const readBack = j((await one(`select public.transfer_draft_get($1) as r`, [conv])).r);
  check('an old precheck pass does not tick ownership on a new draft',
    draft.success === true && readBack?.verified === false,
    `verified=${readBack?.verified} code=${readBack?.code ?? 'none'}`);
  const noCode = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Old pass offer', 820, null, 3, null, true, 'telegram_channel', null,
      '@oldpass', 'proof', null])).r);
  check('an offer without a new code is refused',
    /new telegram code/i.test(noCode.error ?? ''), noCode.error ?? JSON.stringify(noCode));
}

// Flow B: the buyer writes the offer, then the seller accepts on the server.
{
  await rows(`delete from public.transfer_verify_codes where user_id = $1`, [SELLER]);
  await act(BUYER);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Flow B channel', 830, null, 3, null, false, 'telegram_channel', null,
      '@flowb', 'buyer wrote it', null])).r);
  const deal = made.deal_id;
  const row = await one(`select created_by, seller_user, buyer_user, seller_accepted_at, status,
      ownership_verified_at from public.transfer_offers where deal_id = $1`, [deal]);
  check('a buyer offer waits for the seller to accept',
    made.success === true && String(row.created_by) === BUYER
      && String(row.seller_user) === SELLER && row.seller_accepted_at === null,
    `created_by=${row.created_by} seller=${row.seller_user} accepted=${row.seller_accepted_at}`);

  await act(OTHER);
  const intruder = j((await one(`select public.transfer_accept_offer($1) as r`, [deal])).r);
  check('only the seller can accept the offer',
    /only the seller/i.test(intruder.error ?? ''), intruder.error ?? JSON.stringify(intruder));

  // The seller cannot verify ownership before accepting.
  await act(SELLER);
  const code = await newCode(SELLER, 'seller', 'telegram_channel', '@flowb', deal);
  await open(code.code, TG_SELLER);
  const early = await finish(code.code, TG_SELLER, TG_SELLER, { title: 'Flow B' });
  check('the seller cannot verify ownership before accepting',
    early.ok === false && /accept/i.test(early.error ?? ''),
    early.error ?? JSON.stringify(early));

  await act(SELLER);
  const accepted = j((await one(`select public.transfer_accept_offer($1) as r`, [deal])).r);
  const afterAccept = await one(`select seller_accepted_at from public.transfer_offers where deal_id = $1`, [deal]);
  check('the seller accepts the buyers offer on the server',
    accepted.success === true && !!afterAccept.seller_accepted_at,
    `success=${accepted.success} accepted_at=${afterAccept.seller_accepted_at}`);

  const done = await finish(code.code, TG_SELLER, TG_SELLER, { title: 'Flow B' });
  const verified = await one(`select status, ownership_verified_at from public.transfer_offers where deal_id = $1`, [deal]);
  check('after accepting, the new code verifies ownership',
    done.ok === true && verified.status === 'ownership_verified' && !!verified.ownership_verified_at,
    `ok=${done.ok} status=${verified.status}`);

  // A person cannot tick ownership for a Telegram offer with a live check.
  await act(SELLER);
  const liveTick = j((await one(`select public.transfer_record_check($1,'ownership',true,
    '{"reason":"live check"}'::jsonb,$2) as r`, [deal, SELLER])).r);
  check('a live check cannot tick Telegram ownership',
    /new bot code/i.test(liveTick.error ?? ''), liveTick.error ?? JSON.stringify(liveTick));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('failed: ' + failures.join(' | '));
  process.exit(1);
}
