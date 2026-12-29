// Tests for the P2P USDT feature.
//
//   node tests/usdt/run.mjs
//
// Part 1 runs the pure verification rules with no network and no clock.
// Part 2 runs the real SQL from supabase/migrations on PostgreSQL (PGlite),
// with the Supabase furniture stubbed in tests/usdt/stubs.sql.

import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { verifyUsdtTransfer, isTimedOut } from '../../src/lib/usdtVerify.ts';

let passed = 0;
const failures = [];
function check(name, ok, proof) {
  if (ok) { passed += 1; console.log(`PASS  ${name} — ${proof}`); }
  else { failures.push(name); console.log(`FAIL  ${name} — ${proof}`); }
}

/* ============================================================ part 1: rules == */

const ACCEPTED = '2026-12-29T10:00:00.000Z';
const LATER = '2026-12-29T10:05:00.000Z';

const ADDR = {
  trc20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  erc20: '0x1111111111111111111111111111111111111111',
  bep20: '0x2222222222222222222222222222222222222222',
  spl: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  polygon: '0x3333333333333333333333333333333333333333',
};
const CONTRACT = {
  trc20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  erc20: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  bep20: '0x55d398326f99059fF775485246999027B3197955',
  spl: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  polygon: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
};
const TXID = {
  trc20: 'a'.repeat(64),
  erc20: '0x' + 'b'.repeat(64),
  bep20: '0x' + 'c'.repeat(64),
  spl: '5'.repeat(88),
  polygon: '0x' + 'd'.repeat(64),
};

const input = (over = {}) => ({
  network: 'trc20',
  txHash: TXID.trc20,
  expectedAddress: ADDR.trc20,
  expectedAmountUsdt: 100,
  acceptedAt: ACCEPTED,
  now: LATER,
  ...over,
});

const chainTx = (over = {}) => ({
  found: true,
  network: 'trc20',
  status: 'success',
  tokenAddress: CONTRACT.trc20,
  to: ADDR.trc20,
  amountUsdt: 100,
  timestamp: LATER,
  confirmations: 25,
  ...over,
});

// Happy path on every network.
for (const network of Object.keys(ADDR)) {
  const out = verifyUsdtTransfer(
    input({ network, txHash: TXID[network], expectedAddress: ADDR[network] }),
    // 200 confirmations clears every network's finality depth.
    chainTx({ network, tokenAddress: CONTRACT[network], to: ADDR[network], confirmations: 200 }),
  );
  check(`happy path ${network}`, out.status === 'verified', `${out.status} ${out.code}`);
}

check('verified carries the amount and confirmations',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx());
    return out.status === 'verified' && out.amountUsdt === 100 && out.confirmations === 25;
  })(), 'amount and confirmations returned');

check('rounding inside 0.01 is accepted',
  verifyUsdtTransfer(input(), chainTx({ amountUsdt: 99.995 })).status === 'verified',
  '99.995 for 100 passes');

check('wrong network is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ network: 'bep20' }));
    return out.status === 'failed' && out.code === 'wrong_network';
  })(), 'bep20 tx against trc20 order');

check('wrong token is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ tokenAddress: 'TNotUsdtContractAtAll1111111111111' }));
    return out.status === 'failed' && out.code === 'wrong_token';
  })(), 'other token contract');

check('wrong recipient is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ to: 'TBuyerOtherAddress1111111111111111111' }));
    return out.status === 'failed' && out.code === 'wrong_recipient';
  })(), 'USDT to a different address');

check('insufficient amount is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ amountUsdt: 99.5 }));
    return out.status === 'failed' && out.code === 'insufficient_amount';
  })(), '99.5 of 100');

check('too much USDT is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ amountUsdt: 120 }));
    return out.status === 'failed' && out.code === 'amount_mismatch';
  })(), '120 of 100');

check('tx older than the acceptance is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ timestamp: '2026-12-29T09:00:00.000Z' }));
    return out.status === 'failed' && out.code === 'tx_too_old';
  })(), 'one hour before acceptance');

check('unknown tx is rejected',
  (() => {
    const out = verifyUsdtTransfer(input(), { found: false });
    return out.status === 'failed' && out.code === 'tx_not_found';
  })(), 'explorer found nothing');

check('failed on chain is rejected',
  verifyUsdtTransfer(input(), chainTx({ status: 'failed' })).code === 'tx_failed',
  'receipt status 0');

check('pending confirmations stay pending',
  (() => {
    const out = verifyUsdtTransfer(input(), chainTx({ confirmations: 3 }));
    return out.status === 'pending' && out.code === 'insufficient_confirmations' && out.confirmations === 3;
  })(), '3 of 19');

check('enough confirmations complete the order',
  verifyUsdtTransfer(input(), chainTx({ confirmations: 19 })).status === 'verified',
  '19 of 19');

check('a used txid is rejected even when everything else matches',
  (() => {
    const out = verifyUsdtTransfer(input({ txidAlreadyUsed: true }), chainTx());
    return out.status === 'failed' && out.code === 'txid_reused';
  })(), 'double submit');

check('a reorg below finality is rejected',
  (() => {
    const out = verifyUsdtTransfer(input({ previouslyVerified: true }), chainTx({ confirmations: 2 }));
    return out.status === 'failed' && out.code === 'reorg_risk';
  })(), '2 confirmations after 19');

check('bad address shape is rejected',
  verifyUsdtTransfer(input({ expectedAddress: 'not-an-address' }), chainTx()).code === 'invalid_address',
  'free text address');

check('bad txid shape is rejected',
  verifyUsdtTransfer(input({ txHash: '0x123' }), chainTx()).code === 'invalid_txid',
  'short txid');

check('pending tx that is not in a block stays pending',
  verifyUsdtTransfer(input({ txHash: TXID.trc20 }), chainTx({ status: 'pending' })).status === 'pending',
  'mempool tx');

check('timeout after the allowed window',
  isTimedOut('2026-12-29T08:00:00Z', '2026-12-29T10:00:00Z', 1) === true
  && isTimedOut('2026-12-29T09:30:00Z', '2026-12-29T10:00:00Z', 1) === false,
  '2h > 1h, 30m < 1h');

/* ============================================================== part 2: SQL == */

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const db = new PGlite();
const rows = async (text, params = []) => (await db.query(text, params)).rows;
const one = async (text, params = []) => (await rows(text, params))[0];
const act = async (uid) => { await db.query(`select set_config('test.uid', $1, false)`, [uid ?? '']); };
const role = async (r) => { await db.query(`select set_config('test.role', $1, false)`, [r ?? '']); };
const j = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const rpc = async (sql, params) => j((await one(sql, params)).r);

await db.exec(read('tests/usdt/stubs.sql'));
await db.exec(read('supabase/migrations/20261229100000_p2p_usdt.sql'));
await db.exec(read('supabase/migrations/20261229120000_p2p_usdt_chat.sql'));
console.log('schema: p2p usdt migration loaded\n');

const SELLER = 'b0000000-0000-4000-8000-000000000001';
const BUYER = 'b0000000-0000-4000-8000-000000000002';
const ADMIN = 'b0000000-0000-4000-8000-000000000003';
const OTHER = 'b0000000-0000-4000-8000-000000000004';

await rows(`insert into public.profiles (id, full_name, username, member_id) values
  ('${SELLER}', 'USDT Seller', 'seller', '100001'),
  ('${BUYER}', 'USDT Buyer', 'buyer', '100002'),
  ('${OTHER}', 'Other User', 'other', '100003'),
  ('${ADMIN}', 'Admin User', 'admin', '100004')`);
await rows(`insert into public.is_admin_map (user_id) values ('${ADMIN}')`);

const createOffer = async (buyer = '@buyer', amount = 100, rate = 160, conversation = null) => {
  await act(SELLER);
  return rpc(`select public.p2p_usdt_offer_create($1,$2,$3,$4,$5,$6,$7) as r`,
    [buyer, amount, rate, 'Test offer', '196.0.0.1', 'test-agent', conversation]);
};

// No identity (KYC) gate: any signed-in user can trade.
let res = await createOffer();
check('no KYC gate: a signed-in user creates an offer',
  res.success === true && !!res.offer_id, `offer ${String(res.offer_id).slice(0, 8)}`);
const OFFER = res.offer_id;
check('the identity table is gone',
  (await one(`select to_regclass('public.p2p_usdt_kyc') as t`)).t === null,
  'p2p_usdt_kyc does not exist');

res = await createOffer('@buyer', 5, 160);
check('the minimum USDT limit is enforced',
  /smallest offer/i.test(res.error ?? ''), res.error ?? 'no error');

res = await createOffer('@seller', 100, 160);
check('a seller cannot sell to themselves',
  /another person/i.test(res.error ?? ''), res.error ?? 'no error');

res = await createOffer('@nobody', 100, 160);
check('an unknown buyer is refused',
  /not found/i.test(res.error ?? ''), res.error ?? 'no error');

// Accept.
await act(SELLER);
res = await rpc(`select public.p2p_usdt_offer_accept($1,$2,$3,$4) as r`, [OFFER, null, '196.0.0.1', 'test-agent']);
check('the sender cannot accept their own offer',
  /not for you/i.test(res.error ?? ''), res.error ?? 'no error');

await act(BUYER);
res = await rpc(`select public.p2p_usdt_offer_accept($1,$2,$3,$4) as r`, [OFFER, 'TB-123', '196.0.0.2', 'buyer-agent']);
check('the buyer accepts the offer',
  res.success === true && res.status === 'accepted', `status ${res.status}`);

const acceptedNotice = await one(
  `select title, body from public.notifications where user_id = $1 and title like '%accepted your offer%'`, [SELLER]);
check('the seller is told who accepted',
  !!acceptedNotice && /accepted your offer to buy USD/i.test(acceptedNotice.title),
  acceptedNotice?.title?.slice(0, 60) ?? 'no notification');

// Settlement form.
await act(BUYER);
res = await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER, 101, 'trc20', ADDR.trc20, '196.0.0.2', 'buyer-agent']);
check('the buyer cannot ask for more than the offer',
  /at most/i.test(res.error ?? ''), res.error ?? 'no error');

res = await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER, 100, 'doge', ADDR.trc20, '196.0.0.2', 'buyer-agent']);
check('only the five networks are accepted',
  /five supported networks/i.test(res.error ?? ''), res.error ?? 'no error');

res = await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER, 100, 'trc20', '0x1111111111111111111111111111111111111111', '196.0.0.2', 'buyer-agent']);
check('an address from another network is refused',
  /not valid on TRC20/i.test(res.error ?? ''), res.error ?? 'no error');

res = await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER, 100, 'trc20', ADDR.trc20, '196.0.0.2', 'buyer-agent']);
check('a valid settlement is saved',
  res.success === true && res.status === 'details_submitted', `status ${res.status}`);

const sendNotice = await one(
  `select body from public.notifications where user_id = $1 and title = 'Send the USDT now'`, [SELLER]);
check('the seller is told exactly where to send',
  !!sendNotice?.body && sendNotice.body.includes(ADDR.trc20) && sendNotice.body.includes('100'),
  sendNotice?.body?.slice(0, 70) ?? 'no notification');

// Txid.
const TX1 = 'a'.repeat(64);
await act(BUYER);
res = await rpc(`select public.p2p_usdt_tx_submit($1,$2,$3,$4) as r`, [OFFER, TX1, null, null]);
check('only the seller can submit the txid',
  /only the seller/i.test(res.error ?? ''), res.error ?? 'no error');

await act(SELLER);
res = await rpc(`select public.p2p_usdt_tx_submit($1,$2,$3,$4) as r`, [OFFER, 'abc', null, null]);
check('a short txid is refused',
  /full transaction id/i.test(res.error ?? ''), res.error ?? 'no error');

res = await rpc(`select public.p2p_usdt_tx_submit($1,$2,$3,$4) as r`, [OFFER, TX1, '196.0.0.1', 'seller-agent']);
check('the seller submits the txid',
  res.success === true && res.status === 'verifying', `status ${res.status}`);
const SUB1 = res.submission_id;

// Double submit: same txid on a second offer.
res = await createOffer('@other', 25, 155);
const OFFER2 = res.offer_id;
await act(OTHER);
await rpc(`select public.p2p_usdt_offer_accept($1,$2,$3,$4) as r`, [OFFER2, null, null, null]);
await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER2, 25, 'trc20', ADDR.trc20, null, null]);
await act(SELLER);
res = await rpc(`select public.p2p_usdt_tx_submit($1,$2,$3,$4) as r`, [OFFER2, TX1, null, null]);
check('a reused txid is refused',
  /already used/i.test(res.error ?? ''), res.error ?? 'no error');

// Only the service role may write a result.
await role('authenticated');
res = await rpc(`select public.p2p_usdt_apply_verification($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
  [SUB1, 'verified', 'verified', 'ok', 30, 100, ADDR.trc20, CONTRACT.trc20, LATER, '{}']);
check('the browser cannot mark a transfer verified',
  /only the verification service/i.test(res.error ?? ''), res.error ?? 'no error');

await role('service_role');
res = await rpc(`select public.p2p_usdt_apply_verification($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
  [SUB1, 'pending', 'insufficient_confirmations', '3 of 19 confirmations', 3, 100, ADDR.trc20, CONTRACT.trc20, LATER, '{}']);
check('a pending check keeps the order verifying',
  res.status === 'pending' && (await one(`select status from public.p2p_usdt_offers where id = $1`, [OFFER])).status === 'verifying',
  'order stays verifying');

res = await rpc(`select public.p2p_usdt_apply_verification($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r`,
  [SUB1, 'verified', 'verified', '25 confirmations', 25, 100, ADDR.trc20, CONTRACT.trc20, LATER, '{}']);
const doneOffer = await one(`select status, completed_at from public.p2p_usdt_offers where id = $1`, [OFFER]);
check('a verified check completes both sides',
  res.status === 'verified' && doneOffer.status === 'verified' && !!doneOffer.completed_at,
  `order ${doneOffer.status}`);

const completionNotes = await rows(
  `select user_id from public.notifications where title like '%verified%' or title like '%order complete%'`);
check('both parties are told the order is complete',
  completionNotes.some((n) => n.user_id === SELLER) && completionNotes.some((n) => n.user_id === BUYER),
  `${completionNotes.length} completion notifications`);

// Audit trail.
const audit = await rows(`select action from public.p2p_usdt_audit where offer_id = $1`, [OFFER]);
const actions = audit.map((a) => a.action);
check('every step is in the audit trail',
  ['offer.created', 'offer.accepted', 'settlement.submitted', 'tx.submitted',
   'verification.pending', 'verification.verified', 'offer.completed'].every((a) => actions.includes(a)),
  actions.join(', '));
check('audit rows keep the IP and device',
  (await one(`select ip, user_agent from public.p2p_usdt_audit
               where offer_id = $1 and action = 'settlement.submitted'`, [OFFER])).ip === '196.0.0.2',
  'IP 196.0.0.2 saved');

// Timeout path.
res = await createOffer('@buyer', 30, 150);
const OFFER3 = res.offer_id;
await act(BUYER);
await rpc(`select public.p2p_usdt_offer_accept($1,$2,$3,$4) as r`, [OFFER3, null, null, null]);
await rpc(`select public.p2p_usdt_settlement_submit($1,$2,$3,$4,$5,$6) as r`,
  [OFFER3, 30, 'bep20', ADDR.bep20, null, null]);
await act(SELLER);
res = await rpc(`select public.p2p_usdt_tx_submit($1,$2,$3,$4) as r`, [OFFER3, 'c'.repeat(64), null, null]);
const SUB3 = res.submission_id;
await rows(`update public.p2p_usdt_settings set verification_timeout_hours = 1 where id = 'main'`);
await rows(`update public.p2p_usdt_submissions set created_at = now() - interval '3 hours' where id = $1`, [SUB3]);
await act(ADMIN);
const exp = await rpc(`select public.p2p_usdt_expire() as r`, []);
const timedOffer = await one(`select status, failure_reason from public.p2p_usdt_offers where id = $1`, [OFFER3]);
check('an unconfirmed transfer times out',
  exp.timed_out === 1 && timedOffer.status === 'failed' && /timed out/i.test(timedOffer.failure_reason ?? ''),
  `order ${timedOffer.status}`);

// Report and limits.
await act(ADMIN);
const report = await rows(`select * from public.p2p_usdt_report(null, null)`);
check('the admin report returns one row per offer',
  report.length >= 3 && report.some((r) => r.txid === TX1 && r.status === 'verified'),
  `${report.length} rows`);

await act(BUYER);
try {
  await rows(`select * from public.p2p_usdt_report(null, null)`);
  check('a normal user cannot export the NBE report', false, 'the call was allowed');
} catch (err) {
  check('a normal user cannot export the NBE report',
    /only an admin/i.test(String(err.message ?? err)), String(err.message ?? err).slice(0, 60));
}

await rows(`update public.p2p_usdt_settings set daily_limit_usdt = 150 where id = 'main'`);
await act(BUYER);
const lim = await rpc(`select public.p2p_usdt_limits() as r`, []);
check('limits are read from settings and are configurable',
  lim.daily_limit_usdt === 150 && lim.used_today_usdt >= 100,
  `daily ${lim.daily_limit_usdt}, used ${lim.used_today_usdt}`);

await act(SELLER);
res = await rpc(`select public.p2p_usdt_offer_create('@buyer', 10, 160, null, null, null) as r`, []);
check('the daily limit blocks a large new offer',
  /daily limit/i.test(res.error ?? ''), res.error ?? 'no error');

// Chat room: the offer is made in the conversation with the other person.
await rows(`update public.p2p_usdt_settings set daily_limit_usdt = 20000 where id = 'main'`);
const convId = (await one(`insert into public.conversations (buyer_id, seller_id)
  values ('${BUYER}', '${SELLER}') returning id`)).id;
res = await createOffer('', 40, 158, convId);
check('an offer made in a chat takes the other person as buyer',
  res.success === true && res.buyer_id === BUYER, `buyer ${String(res.buyer_id).slice(0, 8)}`);
const CHAT_OFFER = res.offer_id;

await act(BUYER);
const chatRows = await rows(`select id, usdt_amount, status from public.p2p_usdt_chat_offers($1)`, [convId]);
check('the chat lists the USDT offer for both sides',
  chatRows.length === 1 && chatRows[0].id === CHAT_OFFER && Number(chatRows[0].usdt_amount) === 40,
  `${chatRows.length} card`);

await act(OTHER);
const strangerRows = await rows(`select id from public.p2p_usdt_chat_offers($1)`, [convId]);
check('a stranger sees nothing from that chat',
  strangerRows.length === 0, `${strangerRows.length} rows`);

await act(OTHER);
res = await rpc(`select public.p2p_usdt_offer_create($1,$2,$3,$4,$5,$6,$7) as r`,
  ['', 20, 158, null, null, null, convId]);
check('only a chat member can offer in that chat',
  /not your private chat/i.test(res.error ?? ''), res.error ?? 'no error');

/* ------------------------------------------------------------------ result -- */
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('FAILED:', failures.join(' | '));
  process.exit(1);
}
