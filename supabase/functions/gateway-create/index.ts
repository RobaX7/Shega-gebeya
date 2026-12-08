import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CBE_ACCOUNT = '1000236490746';
const CBE_NAME = 'BINIYAM TADESE WORKU';
const TELEBIRR_NUMBER = '251956579250';
const TELEBIRR_NAME = 'TESHOME LEGESE KIROS';

function isCbeRow(r: any): boolean {
  const name = String(r?.name ?? '').toLowerCase();
  const num = String(r?.account_number ?? '').replace(/\D/g, '');
  // Classify by name/account shape only; `kind` has a wrong default and is
  // unreliable, so it is deliberately ignored here.
  if (name.includes('cbe') || name.includes('commercial')) return true;
  if (num.startsWith('1000') && num.length >= 10) return true;
  return false;
}

function pickPaymentMethod(rows: any, method: string): any {
  if (!Array.isArray(rows)) return null;
  for (const r of rows) {
    const isCbe = isCbeRow(r);
    if (method === 'cbe' && isCbe) return r;
    if (method === 'telebirr' && !isCbe) return r;
  }
  return null;
}

function generateRef(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[buf[i] % chars.length];
  return out;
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

    const { order_id, method } = await req.json();
    if (!order_id || !method) return json({ error: 'missing params' }, 400);
    if (!['telebirr', 'cbe'].includes(method)) return json({ error: 'bad method' }, 400);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: order, error: ordErr } = await admin
      .from('orders')
      .select('id, user_id, total, status')
      .eq('id', order_id)
      .single();

    // Admin-configured payout account for this channel, if any. Falls back to
    // the built-in accounts so checkout keeps working before/without a row.
    // We don't filter by a `kind` column: it may not exist on older DBs, so
    // we read every active row and pick the one that belongs to this channel
    // by name/account shape (or by `kind` when the column is present).
    let payTo = method === 'telebirr' ? TELEBIRR_NUMBER : CBE_ACCOUNT;
    let payToName = method === 'telebirr' ? TELEBIRR_NAME : CBE_NAME;
    try {
      const { data: pms } = await admin
        .from('payment_methods')
        .select('*')
        .eq('is_active', true)
        .order('updated_at', { ascending: false });
      const pm = pickPaymentMethod(pms, method);
      if (pm?.account_number) payTo = String(pm.account_number);
      if (pm?.account_holder) payToName = String(pm.account_holder);
    } catch (_e) { /* keep fallback */ }

    if (ordErr || !order) return json({ error: 'order not found' }, 404);
    if (order.user_id !== uid) return json({ error: 'forbidden' }, 403);
    if (!['pending', 'payment_pending'].includes(order.status)) {
      return json({ error: 'order not payable' }, 400);
    }

    const orderRef = generateRef();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    await admin.from('gateway_orders').upsert({
      order_id: order.id,
      gateway_order_ref: orderRef,
      method,
    }, { onConflict: 'order_id' });

    return json({
      order_ref: orderRef,
      pay_exact_amount: Number(order.total),
      pay_to: payTo,
      pay_to_name: payToName,
      method,
      expires_at: expiresAt,
    }, 200);
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
