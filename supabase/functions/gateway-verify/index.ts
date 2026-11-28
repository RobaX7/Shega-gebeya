import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

// --- Inlined from _shared/shega.ts (dashboard upload can't resolve shared modules) ---
const SHEGA_BASE_URL = 'https://api.robel.bond';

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

async function verifyWithShega(params: {
  transactionId?: string;
  smsText?: string;
  expectedAmount: number;
  orderRef: string;
}): Promise<{ ok: true; transactionId: string; amount: number; amountCents: number; paidAt: string | null; idempotent: boolean } | { ok: false; reason: string; retryable: boolean }> {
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

  let res: Response;
  try {
    res = await fetch(`${SHEGA_BASE_URL}/verify`, {
      method: 'POST',
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, reason: 'Telebirr is not reachable right now. Please try again in a moment.', retryable: true };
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
  return { ok: false, reason, retryable };
}
// --- end inlined helper ---

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CBE_NAME = 'BINIYAM TADESE WORKU';
const CBE_ACCOUNT_TAIL = '0746';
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

    const wantName = CBE_NAME.toUpperCase();
    const gotName = creditHolder.toUpperCase();
    if (wantName !== gotName && !gotName.includes(wantName) && !wantName.includes(gotName)) {
      return json({ ok: false, reason: 'This payment was sent to a different account. Please send it to the account shown above.' }, 200);
    }

    const acctDigits = creditAcct.replace(/\D/g, '');
    if (acctDigits.length < 4) {
      return json({ ok: false, reason: 'We could not read the receiver account on this receipt.' }, 200);
    }
    const acctTail = acctDigits.slice(-4);
    if (acctTail !== CBE_ACCOUNT_TAIL) {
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
