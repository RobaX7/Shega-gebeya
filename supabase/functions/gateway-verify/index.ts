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

const CBE_NAME = 'BINIYAM TADESE WORKU';
const CBE_ACCOUNT_TAIL = '0746';

function isCbeRow(r: any): boolean {
  const name = String(r?.name ?? '').toLowerCase();
  const num = String(r?.account_number ?? '').replace(/\D/g, '');
  if (r?.kind === 'cbe') return true;
  if (r?.kind === 'telebirr') return false;
  if (name.includes('cbe') || name.includes('commercial')) return true;
  if (num.startsWith('1000') && num.length >= 10) return true;
  return false;
}

function pickCbeAccount(rows: any): { name: string; tail: string } | null {
  if (!Array.isArray(rows)) return null;
  for (const r of rows) {
    if (!isCbeRow(r)) continue;
    const name = String(r.account_holder ?? '').trim();
    const num = String(r.account_number ?? '').replace(/\D/g, '');
    if (name && num.length >= 4) return { name, tail: num.slice(-4) };
  }
  return null;
}
const CBE_APP_ID = 'd1292e42-7400-49de-a2d3-9731caa4c819';
const CBE_APP_VER = '0a01980b-9859-1369-8198-59f403820000';

function extractCBECode(input: string): string | null {
  const s = input.trim();
  const m = s.match(/mbreciept\.cbe\.com\.et\/(v2-[A-Za-z0-9]+)/);
  if (m) return m[1];
  if (/^v2-[A-Za-z0-9]{10,40}$/.test(s)) return s;
  if (/^[A-Za-z0-9]{15,40}$/.test(s)) return `v2-${s}`;
  return null;
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader) return json({ error: 'unauthenticated' }, 401);

    const supaUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const { order_id, reference } = await req.json();
    if (!order_id || !reference) return json({ error: 'missing params' }, 400);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: order, error: ordErr } = await admin
      .from('orders')
      .select('id, user_id, total, status, gateway_ref, created_at')
      .eq('id', order_id)
      .single();

    if (ordErr || !order) return json({ error: 'order not found' }, 404);
    if (order.user_id !== uid) return json({ error: 'forbidden' }, 403);

    if (order.status === 'paid') {
      if (order.gateway_ref) {
        return json({ ok: true, already: true, transaction_id: order.gateway_ref, amount: order.total }, 200);
      }
      return json({ ok: false, reason: 'This order is already paid.' }, 200);
    }
    if (!['pending', 'payment_pending'].includes(order.status)) {
      return json({ ok: false, reason: 'This order can no longer be paid.' }, 200);
    }

    const { data: gOrder } = await admin
      .from('gateway_orders')
      .select('method')
      .eq('order_id', order.id)
      .maybeSingle();

    const method = gOrder?.method ?? 'cbe';

    // Admin-configured CBE account, if any. Falls back to the built-in one.
    let cbeName = CBE_NAME;
    let cbeTail = CBE_ACCOUNT_TAIL;
    try {
      const { data: pms } = await admin
        .from('payment_methods')
        .select('*')
        .eq('is_active', true);
      const picked = pickCbeAccount(pms);
      if (picked) { cbeName = picked.name; cbeTail = picked.tail; }
    } catch (_e) { /* keep fallback */ }

    if (method === 'telebirr') {
      const raw = String(reference).trim();
      const sms = looksLikeSms(raw);
      const ref = extractTelebirrRef(raw);
      if (!sms && !ref) {
        return json({ ok: false, reason: 'That transaction number looks wrong. Please check it and try again.' }, 200);
      }

      const result = await verifyWithShega({
        transactionId: sms ? undefined : (ref ?? raw),
        smsText: sms ? raw : undefined,
        expectedAmount: Number(order.total),
        orderRef: order.id,
      });

      if (!result.ok) {
        return json({ ok: false, reason: result.reason, retryable: result.retryable }, 200);
      }

      // The money has to have moved after this order existed. Without this a
      // receipt from weeks ago, reused for the same amount, marks a fresh order
      // as paid — the receipt itself is genuine, it just belongs to the past.
      const timeProblem = paymentTimeProblem(result.paidAt, {
        notBeforeMs: new Date(order.created_at).getTime(),
      });
      if (timeProblem) {
        return json({ ok: false, reason: timeProblem }, 200);
      }

      const txnId = result.transactionId || ref || raw;

      const { data: existing } = await admin
        .from('orders')
        .select('id')
        .eq('gateway_ref', txnId)
        .neq('id', order.id)
        .maybeSingle();

      if (existing) {
        return json({ ok: false, reason: 'This reference was already used on a previous order.' }, 200);
      }

      // A transfer that topped up the wallet must not also pay for an order.
      const { data: usedByTopup } = await admin
        .from('wallet_topup_orders')
        .select('id')
        .eq('gateway_ref', txnId)
        .limit(1)
        .maybeSingle();

      if (usedByTopup) {
        return json({ ok: false, reason: 'This reference was already used for a wallet top up.' }, 200);
      }

      const now = new Date().toISOString();

      const { error: updErr } = await admin
        .from('orders')
        .update({
          status: 'paid',
          paid_at: now,
          payment_reference: txnId,
          gateway_ref: txnId,
          gateway_method: 'telebirr',
          gateway_verified_at: now,
        })
        .eq('id', order.id)
        .in('status', ['pending', 'payment_pending']);

      if (updErr) {
        return json({ ok: false, reason: 'Something went wrong on our side. Please try again.' }, 200);
      }

      return json({
        ok: true,
        transaction_id: txnId,
        amount: result.amount,
        paid_at: result.paidAt,
        idempotent: result.idempotent,
      }, 200);
    }

    const code = extractCBECode(String(reference));
    if (!code) return json({ ok: false, reason: 'That CBE link looks wrong. Please paste the full link from your SMS.' }, 200);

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
      return json({ ok: false, reason: 'CBE is not reachable right now. Please try again in a moment.' }, 200);
    }

    if (cbeRes.status === 404) {
      return json({ ok: false, reason: 'We could not find this CBE receipt. Please check the link and try again.' }, 200);
    }
    if (!cbeRes.ok) {
      return json({ ok: false, reason: 'CBE is temporarily unavailable. Please try again later.' }, 200);
    }

    const data = await cbeRes.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return json({ ok: false, reason: 'We could not read this CBE receipt.' }, 200);
    }

    const amount = Number(data.amountCredited ?? 0);
    const status = String(data.status ?? '').toUpperCase();
    const txnId = String(data.id ?? '').trim();
    const creditHolder = String(data.creditAccountHolder ?? '').trim();
    const creditAcct = String(data.creditAccountNo ?? '');
    const dateTimes = Array.isArray(data.dateTimes) ? data.dateTimes[0] : null;

    if (!['COMPLETED', 'SUCCESS', 'SUCCESSFUL'].includes(status)) {
      return json({ ok: false, reason: 'This transaction was not completed successfully.' }, 200);
    }
    if (!txnId) return json({ ok: false, reason: 'We could not read the reference number on this receipt.' }, 200);
    if (!amount) return json({ ok: false, reason: 'We could not read the amount on this receipt.' }, 200);

    if (Math.abs(amount - Number(order.total)) > 0.001) {
      return json({
        ok: false,
        reason: `The amount you sent (${amount} ETB) does not match this order (${order.total} ETB). Please send the exact amount shown above.`,
      }, 200);
    }

    const wantName = cbeName.toUpperCase();
    const gotName = creditHolder.toUpperCase();
    if (wantName !== gotName && !gotName.includes(wantName) && !wantName.includes(gotName)) {
      return json({ ok: false, reason: 'This payment was sent to a different account. Please send it to the account shown above.' }, 200);
    }

    const acctDigits = creditAcct.replace(/\D/g, '');
    if (acctDigits.length < 4) {
      return json({ ok: false, reason: 'We could not read the receiver account on this receipt.' }, 200);
    }
    const acctTail = acctDigits.slice(-4);
    if (acctTail !== cbeTail) {
      return json({ ok: false, reason: 'This payment was sent to a different account. Please send it to the account shown above.' }, 200);
    }

    if (dateTimes) {
      const paidMs = new Date(dateTimes).getTime();
      const createdMs = new Date(order.created_at).getTime();
      if (paidMs && createdMs && paidMs < createdMs - 5 * 60 * 1000) {
        return json({ ok: false, reason: 'This payment was made before the order was created. Please start a new order.' }, 200);
      }
    }

    const { data: existing } = await admin
      .from('orders')
      .select('id')
      .eq('gateway_ref', txnId)
      .neq('id', order.id)
      .maybeSingle();

    if (existing) {
      return json({ ok: false, reason: 'This reference was already used on a previous order.' }, 200);
    }

    // A transfer that topped up the wallet must not also pay for an order.
    const { data: usedByTopup } = await admin
      .from('wallet_topup_orders')
      .select('id')
      .eq('gateway_ref', txnId)
      .limit(1)
      .maybeSingle();

    if (usedByTopup) {
      return json({ ok: false, reason: 'This reference was already used for a wallet top up.' }, 200);
    }

    const now = new Date().toISOString();

    const { error: updErr } = await admin
      .from('orders')
      .update({
        status: 'paid',
        paid_at: now,
        payment_reference: txnId,
        gateway_ref: txnId,
        gateway_verified_at: now,
      })
      .eq('id', order.id)
      .in('status', ['pending', 'payment_pending']);

    if (updErr) {
      return json({ ok: false, reason: 'Something went wrong on our side. Please try again.' }, 200);
    }

    return json({
      ok: true,
      transaction_id: txnId,
      amount,
      paid_at: dateTimes,
    }, 200);
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
