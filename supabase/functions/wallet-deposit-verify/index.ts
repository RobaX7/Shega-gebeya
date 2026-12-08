import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

// --- Inlined from _shared/shega.ts (dashboard upload can't resolve shared modules) ---
const SHEGA_BASE_URL = 'https://api.robel.bond';

// One buyer tap has to survive a slow receipt. The first fetch of a receipt is
// often answered with a retryable error while Telebirr is still publishing it,
// so transient answers are retried here instead of bouncing the user.
const SHEGA_ATTEMPTS = 3;
const SHEGA_RETRY_DELAY_MS = 1500;
const SHEGA_TIMEOUT_MS = 25_000;

// Telebirr receipts print Ethiopian local time (EAT = UTC+3, no DST).
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const PAID_BEFORE_ORDER_TOLERANCE_MS = 5 * 60 * 1000;
const PAID_IN_FUTURE_TOLERANCE_MS = 30 * 60 * 1000;
const MAX_DEPOSIT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function extractTelebirrRef(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const url = s.match(/transactioninfo\.ethiotelecom\.et\/receipt\/([A-Za-z0-9]{6,20})/i);
  if (url) return url[1].toUpperCase();
  const bare = s.toUpperCase();
  if (/^[A-Z0-9]{6,20}$/.test(bare)) return bare;
  const token = bare.match(/\b[A-Z0-9]{6,20}\b/);
  return token ? token[0] : null;
}

function looksLikeSms(input: string): boolean {
  const s = input.trim();
  return s.length > 30 && /\s/.test(s);
}

/**
 * The paid_at Shega returns for a Telebirr receipt, in UTC milliseconds.
 *
 * Two readings are returned for an unzoned timestamp: [as EAT, as UTC]. The
 * receipt prints local time, but keeping both readings means a format change
 * downgrades to a 3 hour window instead of rejecting real payments.
 */
function telebirrPaidAtCandidates(raw: unknown): number[] {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return [];

  let year = 0;
  let month = 0;
  let day = 0;
  let rest = '';

  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](.+)$/);
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[ T](.+)$/);
  if (ymd) {
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
    rest = ymd[4];
  } else if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
    rest = dmy[4];
  } else {
    return [];
  }

  const clock = rest.match(/^(\d{2}):(\d{2})(?::(\d{2}))?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/i);
  if (!clock) return [];

  const hour = Number(clock[1]);
  const minute = Number(clock[2]);
  const second = Number(clock[3] ?? 0);
  const zone = clock[4];

  if (month < 1 || month > 12 || day < 1 || day > 31) return [];
  if (hour > 23 || minute > 59 || second > 59) return [];

  const asPrinted = Date.UTC(year, month - 1, day, hour, minute, second);

  if (zone) {
    const digits = zone.replace(':', '');
    const offsetMinutes = zone.toUpperCase() === 'Z'
      ? 0
      : (zone[0] === '-' ? -1 : 1) *
        (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5)));
    return [asPrinted - offsetMinutes * 60_000];
  }

  return [asPrinted - EAT_OFFSET_MS, asPrinted];
}

/**
 * Why this receipt's payment date makes it unusable, or null when it fits.
 *
 * `notBeforeMs` rejects a receipt paid before the order existed, which is what
 * stops an old transaction from settling a brand new order. `maxAgeMs` is the
 * looser check used for wallet top ups, where there is no order to compare to.
 */
function paymentTimeProblem(
  paidAtRaw: unknown,
  limits: { notBeforeMs?: number; maxAgeMs?: number } = {},
): string | null {
  const candidates = telebirrPaidAtCandidates(paidAtRaw);
  if (candidates.length === 0) {
    return 'We could not read the payment date on this receipt. Please contact support.';
  }

  const nowMs = Date.now();
  const earliest = limits.notBeforeMs !== undefined
    ? limits.notBeforeMs - PAID_BEFORE_ORDER_TOLERANCE_MS
    : limits.maxAgeMs !== undefined
      ? nowMs - limits.maxAgeMs
      : Number.NEGATIVE_INFINITY;
  const latest = nowMs + PAID_IN_FUTURE_TOLERANCE_MS;

  if (candidates.some((t) => t >= earliest && t <= latest)) return null;

  if (candidates.every((t) => t < earliest)) {
    return limits.notBeforeMs !== undefined
      ? 'This payment was made before this order was created. Please start a new order and pay again.'
      : 'This receipt is more than 30 days old. Please contact support.';
  }

  return 'The date on this receipt does not look right. Please check the reference and try again.';
}

type ShegaSuccess = {
  ok: true;
  transactionId: string;
  amount: number;
  amountCents: number;
  paidAt: string | null;
  idempotent: boolean;
};
type ShegaFailure = { ok: false; reason: string; retryable: boolean };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shegaTimeoutSignal(): AbortSignal | undefined {
  // AbortSignal.timeout is newer than the runtime; a missing helper must not
  // surface as a network failure inside the fetch try block.
  const timeout = (AbortSignal as any)?.timeout;
  return typeof timeout === "function" ? timeout.call(AbortSignal, SHEGA_TIMEOUT_MS) : undefined;
}

async function verifyWithShega(params: {
  transactionId?: string;
  smsText?: string;
  expectedAmount: number;
  orderRef: string;
}): Promise<ShegaSuccess | ShegaFailure> {
  const key = Deno.env.get('SHEGA_API_KEY') ?? '';
  if (!key) {
    return { ok: false, reason: 'Payment verification is not configured yet. Please contact support.', retryable: false };
  }

  const body: Record<string, unknown> = {
    expected_amount: Number(params.expectedAmount).toFixed(2),
    order_ref: params.orderRef,
  };
  if (params.smsText) body.sms_text = params.smsText;
  else if (params.transactionId) body.transaction_id = params.transactionId;

  let failure: ShegaFailure = {
    ok: false,
    reason: 'Telebirr is not reachable right now. Please try again in a moment.',
    retryable: true,
  };

  for (let attempt = 1; attempt <= SHEGA_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      const timeout = shegaTimeoutSignal();
      res = await fetch(`${SHEGA_BASE_URL}/verify`, {
        method: 'POST',
        headers: { 'x-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...(timeout ? { signal: timeout } : {}),
      });
    } catch {
      failure = { ok: false, reason: 'Telebirr is not reachable right now. Please try again in a moment.', retryable: true };
      if (attempt < SHEGA_ATTEMPTS) {
        await sleep(SHEGA_RETRY_DELAY_MS * attempt);
        continue;
      }
      return failure;
    }

    let data: any = null;
    try { data = await res.json(); } catch { data = null; }

    if (res.status === 200 && data?.ok === true) {
      const amountCents = Number(data.amount_cents ?? 0);
      return {
        ok: true,
        transactionId: String(data.transaction_id ?? params.transactionId ?? '').trim(),
        amount: amountCents / 100,
        amountCents,
        paidAt: data.paid_at ?? null,
        idempotent: data.idempotent === true,
      };
    }

    const reason = String(data?.reason ?? data?.error ?? `verification_failed_${res.status}`);
    const retryable = res.status === 429 || res.status >= 500 || data?.status === 'error' || data?.retryable === true;
    failure = { ok: false, reason, retryable };

    // 429 is the hourly quota: retrying only burns it faster. Rejections
    // (amount, receiver, unknown reference) are final by definition.
    if (res.status === 429 || !retryable || attempt >= SHEGA_ATTEMPTS) return failure;

    await sleep(SHEGA_RETRY_DELAY_MS * attempt);
  }

  return failure;
}
// --- end inlined helper ---

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Same receivers the order checkout uses, holding the same names printed on
// the receipt — a transfer is only accepted when both agree.
const CBE_ACCOUNT = '1000236490746';
const CBE_NAME = 'BINIYAM TADESE WORKU';
const CBE_ACCOUNT_TAIL = '0746';
const CBE_APP_ID = 'd1292e42-7400-49de-a2d3-9731caa4c819';

function isCbeRow(r: any): boolean {
  const name = String(r?.name ?? '').toLowerCase();
  const num = String(r?.account_number ?? '').replace(/\D/g, '');
  if (r?.kind === 'cbe') return true;
  if (r?.kind === 'telebirr') return false;
  if (name.includes('cbe') || name.includes('commercial')) return true;
  if (num.startsWith('1000') && num.length >= 10) return true;
  return false;
}

function pickByMethod(rows: any, method: string): any {
  if (!Array.isArray(rows)) return null;
  for (const r of rows) {
    const isCbe = isCbeRow(r);
    if (method === 'cbe' && isCbe) return r;
    if (method === 'telebirr' && !isCbe) return r;
  }
  return null;
}
const CBE_APP_VER = '0a01980b-9859-1369-8198-59f403820000';
const TELEBIRR_NUMBER = '251956579250';
const TELEBIRR_NAME = 'TESHOME LEGESE KIROS';

const TOPUP_WINDOW_MS = 60 * 60 * 1000;
const REUSE_PENDING_MS = 30 * 60 * 1000;
const MIN_TOPUP = 10;
const MAX_TOPUP = 100000;

function extractCBECode(input: string): string | null {
  const s = input.trim();
  const m = s.match(/mbreciept\.cbe\.com\.et\/(v2-[A-Za-z0-9]+)/);
  if (m) return m[1];
  if (/^v2-[A-Za-z0-9]{10,40}$/.test(s)) return s;
  if (/^[A-Za-z0-9]{15,40}$/.test(s)) return `v2-${s}`;
  return null;
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function refusal(reason: string) {
  return json({ ok: false, reason }, 200);
}

/** Only what the buyer needs to make the transfer — never the whole row. */
async function publicTopup(row: any, admin: any = null) {
  let payTo = row.method === 'telebirr' ? TELEBIRR_NUMBER : CBE_ACCOUNT;
  let payToName = row.method === 'telebirr' ? TELEBIRR_NAME : CBE_NAME;
  if (admin) {
    try {
      const { data: pms } = await admin
        .from('payment_methods')
        .select('*')
        .eq('is_active', true);
      const pm = pickByMethod(pms, row.method === 'telebirr' ? 'telebirr' : 'cbe');
      if (pm?.account_number) payTo = String(pm.account_number);
      if (pm?.account_holder) payToName = String(pm.account_holder);
    } catch (_e) { /* keep fallback */ }
  }
  return {
    id: row.id,
    amount: Number(row.amount),
    method: row.method,
    status: row.status,
    pay_to: payTo,
    pay_to_name: payToName,
    created_at: row.created_at,
    expires_at: row.expires_at,
    verified_at: row.verified_at,
  };
}

/**
 * Step one: record the top up the buyer is about to pay for.
 *
 * The row is the anchor. Verification compares the receipt against its amount
 * and its created_at, so a transfer from before the top up existed — including
 * one already used to pay for an order — cannot be turned into wallet balance.
 */
async function createTopup(admin: any, uid: string, body: any) {
  const method = body?.method === 'telebirr' ? 'telebirr' : body?.method === 'cbe' ? 'cbe' : null;
  if (!method) return refusal('Choose Telebirr or CBE first.');

  const raw = Number(body?.amount);
  if (!Number.isFinite(raw) || raw <= 0) return refusal('Enter the amount you want to top up.');
  const amount = Math.round(raw * 100) / 100;
  if (amount < MIN_TOPUP) return refusal(`Minimum top up is ${MIN_TOPUP} ETB.`);
  if (amount > MAX_TOPUP) return refusal('For a top up above 100,000 ETB, please contact support.');

  // Stepping back and forth must not litter pending rows, so a recent pending
  // top up for the same amount and method is handed back instead of a new one.
  const { data: reusable } = await admin
    .from('wallet_topup_orders')
    .select('*')
    .eq('user_id', uid)
    .eq('status', 'pending')
    .eq('method', method)
    .eq('amount', amount)
    .gt('expires_at', new Date().toISOString())
    .gte('created_at', new Date(Date.now() - REUSE_PENDING_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (reusable) return json({ ok: true, topup: await publicTopup(reusable, admin) }, 200);

  const { data: created, error } = await admin
    .from('wallet_topup_orders')
    .insert({
      user_id: uid,
      amount,
      method,
      expires_at: new Date(Date.now() + TOPUP_WINDOW_MS).toISOString(),
    })
    .select('*')
    .single();

  if (error || !created) {
    return json({ error: 'Could not start the top up. Please try again.', detail: error?.message }, 500);
  }

  return json({ ok: true, topup: await publicTopup(created, admin) }, 200);
}

/** Credit the wallet and settle the top up, in that order. */
async function settle(
  admin: any,
  uid: string,
  topup: any,
  p: { txnId: string; amount: number; method: string; reference: string; paidAt: unknown },
) {
  const txnId = p.txnId.trim();
  if (!txnId) return refusal('We could not read the reference number on this receipt.');

  // One transfer must never pay for two things: not an order and a top up, and
  // not two top ups.
  const [{ data: usedByOrder }, { data: usedByTopup }] = await Promise.all([
    admin.from('orders').select('id').eq('gateway_ref', txnId).limit(1).maybeSingle(),
    admin.from('wallet_topup_orders').select('id').eq('gateway_ref', txnId).neq('id', topup.id).limit(1).maybeSingle(),
  ]);

  if (usedByOrder) return refusal('This reference was already used to pay for an order.');
  if (usedByTopup) return refusal('This reference was already used for another top up.');

  const { data: credit, error: creditErr } = await admin.rpc('credit_wallet_deposit', {
    p_user: uid,
    p_amount: p.amount,
    p_txn_id: txnId,
    p_reference: String(p.reference).slice(0, 500),
    p_method: p.method,
  });

  if (creditErr) {
    return json({ error: 'Top up could not be credited. Please contact support.', detail: creditErr.message }, 500);
  }
  if (!credit?.ok) {
    if (credit?.reason === 'already_used') return refusal('This reference was already used.');
    return refusal('Top up could not be credited. Please contact support.');
  }

  await admin
    .from('wallet_topup_orders')
    .update({
      status: 'paid',
      gateway_ref: txnId,
      verified_at: new Date().toISOString(),
      receipt: String(p.reference).slice(0, 500),
    })
    .eq('id', topup.id)
    .eq('status', 'pending');

  const paidTopup = { ...(await publicTopup(topup, admin)), status: 'paid', verified_at: new Date().toISOString() };
  return json({
    ok: true,
    transaction_id: txnId,
    amount: p.amount,
    balance: credit.balance,
    paid_at: p.paidAt ?? null,
    topup: paidTopup,
  }, 200);
}

/** Step two: check the transfer against the recorded top up. */
async function verifyTopup(admin: any, uid: string, body: any) {
  const topupId = String(body?.topup_id ?? '').trim();
  const reference = String(body?.reference ?? '').trim();
  if (!topupId || !reference) return refusal('The top up or the reference is missing. Please try again.');

  const { data: topup, error } = await admin
    .from('wallet_topup_orders')
    .select('*')
    .eq('id', topupId)
    .maybeSingle();

  if (error || !topup) return refusal('We could not find this top up. Please start a new one.');
  if (topup.user_id !== uid) return refusal('This top up does not belong to your account.');
  if (topup.status === 'paid') {
    return json({ ok: true, already: true, amount: Number(topup.amount), topup: await publicTopup(topup, admin) }, 200);
  }
  if (topup.status !== 'pending') return refusal('This top up can no longer be paid. Please start a new one.');
  if (new Date(topup.expires_at).getTime() < Date.now()) {
    return refusal('This top up window has closed. Please start a new top up.');
  }

  const amount = Number(topup.amount);
  const createdMs = new Date(topup.created_at).getTime();

  // Admin-configured CBE payout account, if any.
  let cbeName = CBE_NAME;
  let cbeTail = CBE_ACCOUNT_TAIL;
  try {
    const { data: pms } = await admin
      .from('payment_methods')
      .select('*')
      .eq('is_active', true);
    const pm = pickByMethod(pms, 'cbe');
    if (pm?.account_holder) cbeName = String(pm.account_holder);
    if (pm?.account_number) {
      const d = String(pm.account_number).replace(/\D/g, '');
      if (d.length >= 4) cbeTail = d.slice(-4);
    }
  } catch (_e) { /* keep fallback */ }

  if (topup.method === 'telebirr') {
    const raw = reference;
    const sms = looksLikeSms(raw);
    const ref = extractTelebirrRef(raw);
    if (!sms && !ref) {
      return refusal('That transaction number looks wrong. Please check it and try again.');
    }

    const result = await verifyWithShega({
      transactionId: sms ? undefined : (ref ?? raw),
      smsText: sms ? raw : undefined,
      expectedAmount: amount,
      orderRef: topup.id,
    });

    if (!result.ok) {
      return json({ ok: false, reason: result.reason, retryable: result.retryable }, 200);
    }

    // Same rule as an order: the money has to have moved after this top up was
    // created. This is what stops a receipt from the past being cashed in.
    const timeProblem = paymentTimeProblem(result.paidAt, { notBeforeMs: createdMs });
    if (timeProblem) {
      return refusal(timeProblem.replace('this order', 'this top up').replace('new order', 'new top up'));
    }

    if (!(result.amountCents > 0)) return refusal('We could not read the amount on this receipt.');
    if (result.amount + 0.001 < amount) {
      return refusal(`This transfer is ${result.amount} ETB but the top up is ${amount} ETB. Please send the exact amount.`);
    }

    return settle(admin, uid, topup, {
      txnId: result.transactionId || ref || raw,
      amount: result.amount,
      method: 'Telebirr',
      reference: raw,
      paidAt: result.paidAt,
    });
  }

  const code = extractCBECode(reference);
  if (!code) return refusal('That CBE link looks wrong. Please paste the full link from your SMS.');

  const cbeUrl = `https://Mb.cbe.com.et/api/v1/transactions/public/transaction-detail/${code}`;
  let cbeRes: Response;
  try {
    cbeRes = await fetch(cbeUrl, {
      headers: {
        'Accept': 'application/json',
        'X-App-ID': CBE_APP_ID,
        'X-App-Version': CBE_APP_VER,
        'Origin': 'https://mbreciept.cbe.com.et',
        'Referer': `https://mbreciept.cbe.com.et/${code}`,
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13)',
      },
    });
  } catch (_e) {
    return refusal('CBE is not reachable right now. Please try again in a moment.');
  }

  if (cbeRes.status === 404) return refusal('We could not find this CBE receipt. Please check the link.');
  if (!cbeRes.ok) return refusal('CBE is temporarily unavailable. Please try again in a moment.');

  const data = await cbeRes.json().catch(() => null);
  if (!data || typeof data !== 'object') return refusal('We could not read this CBE receipt.');

  const paidAmount = Number(data.amountCredited ?? 0);
  const status = String(data.status ?? '').toUpperCase();
  const txnId = String(data.id ?? '').trim();
  const creditHolder = String(data.creditAccountHolder ?? '').trim();
  const creditAcct = String(data.creditAccountNo ?? '');
  const dateTimes = Array.isArray(data.dateTimes) ? data.dateTimes[0] : null;

  if (!['COMPLETED', 'SUCCESS', 'SUCCESSFUL'].includes(status)) {
    return refusal('This transaction was not successful.');
  }
  if (!txnId) return refusal('We could not read the reference number on this receipt.');
  if (!paidAmount) return refusal('We could not read the amount on this receipt.');

  if (paidAmount + 0.001 < amount) {
    return refusal(`This transfer is ${paidAmount} ETB but the top up is ${amount} ETB. Please send the exact amount.`);
  }

  const wantName = cbeName.toUpperCase();
  const gotName = creditHolder.toUpperCase();
  if (wantName !== gotName && !gotName.includes(wantName) && !wantName.includes(gotName)) {
    return refusal('This payment was sent to a different account.');
  }

  const acctDigits = creditAcct.replace(/\D/g, '');
  if (acctDigits.length < 4) return refusal('We could not read the receiver account on this receipt.');
  if (acctDigits.slice(-4) !== cbeTail) {
    return refusal('This payment was sent to a different account.');
  }

  if (dateTimes) {
    const paidMs = new Date(dateTimes).getTime();
    if (paidMs && paidMs < createdMs - 5 * 60 * 1000) {
      return refusal('This payment was made before this top up was created. Please start a new top up and pay again.');
    }
  }

  return settle(admin, uid, topup, {
    txnId,
    amount: paidAmount,
    method: 'CBE',
    reference,
    paidAt: dateTimes,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader) return json({ error: 'unauthenticated' }, 401);

    const supaUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    if (body.action === 'create') return await createTopup(admin, uid, body);
    if (body.action === 'verify') return await verifyTopup(admin, uid, body);

    // The old shape (reference plus an amount sent by the browser, with no
    // recorded top up) is exactly the hole this version closes.
    return refusal('Please start the top up again from your wallet.');
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
