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

await rows(`insert into public.profiles (id, display_name) values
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
    `select public.transfer_verify_finish($1,$2,$3,$4,$5,$6,$7) as r`,
    [code, tgId, opts.username ?? null, creatorId,
      opts.sellerAdmin ?? false, opts.chatId ?? CHAT, opts.title ?? 'Mela Deals'],
  )).r);
const open = async (code, tgId) =>
  j((await one(`select public.transfer_verify_open($1,$2) as r`, [code, tgId])).r);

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

  // A second live offer for the same channel must be refused, and it must not
  // leave an orphan deal behind.
  const before = (await one(`select count(*)::int as n from public.deals`)).n;
  const dup = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Mela Deals again', 900, null, 3, null, true, 'telegram_channel', null,
      '@MELADEALS', 'same channel', null])).r);
  const after = (await one(`select count(*)::int as n from public.deals`)).n;
  check('the same channel cannot sit in two live offers',
    !!dup.error && before === after, `error="${dup.error}" deals ${before}->${after}`);

  await act(BUYER);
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
  await rows(`insert into public.transfer_prechecks (user_id, asset_type, asset_ref, method, passed, reason)
    values ($1,'telegram_channel','@secondchan','telegram_channel',true,'test')`, [SELLER]);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Second channel', 500, null, 3, null, true, 'telegram_channel', null,
      '@secondchan', 'proof note', null])).r);
  await act(BUYER);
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
  await rows(`insert into public.transfer_prechecks (user_id, asset_type, asset_ref, method, passed, reason)
    values ($1,'telegram_channel','@disputech','telegram_channel',true,'test')`, [SELLER]);
  const made = j((await one(
    `select public.create_transfer_offer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as r`,
    [conv, 'Disputed channel', 700, null, 3, null, true, 'telegram_channel', null,
      '@disputech', 'proof note', null])).r);
  await act(BUYER);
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
  await rows(`update public.transfer_offers set status = 'admin_approved' where deal_id = $1`, [made.deal_id]);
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

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('failed: ' + failures.join(' | '));
  process.exit(1);
}
