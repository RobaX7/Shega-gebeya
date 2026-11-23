import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const auth = req.headers.get('Authorization') ?? '';
    const supaUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const { order_id } = await req.json().catch(() => ({}));
    if (!order_id) return json({ error: 'missing order_id' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: order } = await admin.from('orders').select('*, items:order_items(*)').eq('id', order_id).maybeSingle();
    if (!order) return json({ error: 'order not found' }, 404);
    if (order.user_id !== uid) return json({ error: 'forbidden' }, 403);
    if (order.status === 'paid' || order.status === 'completed') return json({ error: 'already paid' }, 409);

    const env = Deno.env.get('TELEBIRR_ENVIRONMENT') ?? '';
    const appId = Deno.env.get('TELEBIRR_FABRIC_APP_ID') ?? '';
    const appSecret = Deno.env.get('TELEBIRR_APP_SECRET') ?? '';
    const merchantAppId = Deno.env.get('TELEBIRR_MERCHANT_APP_ID') ?? '';
    const merchantCode = Deno.env.get('TELEBIRR_MERCHANT_CODE') ?? '';
    const privateKeyPem = Deno.env.get('TELEBIRR_PRIVATE_KEY') ?? '';
    const notifyUrl = Deno.env.get('TELEBIRR_NOTIFY_URL') ?? '';
    const redirectUrl = Deno.env.get('TELEBIRR_REDIRECT_URL') ?? '';

    if (!env || !appId || !appSecret || !merchantAppId || !merchantCode || !privateKeyPem) {
      return json({
        error: 'telebirr_not_configured',
        message: 'Telebirr is not configured on the server yet. Contact the site admin.'
      }, 503);
    }

    const baseUrl = env === 'production' ? 'https://api.telebirr.et' : 'https://api.telebirr.et/sandbox';
    const merchantOrderId = `SG-${order.id.replace(/-/g, '').slice(0, 16)}-${Date.now()}`;
    const totalAmount = Number(order.total).toFixed(2);
    const nonce = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const timestamp = Date.now().toString();

    const payload = {
      appId: merchantAppId, merchantCode, nonce, timestamp, totalAmount,
      subject: `Shega Gebeya order ${order.id.slice(0, 8)}`,
      outTradeNo: merchantOrderId, returnUrl: redirectUrl, notifyUrl, timeoutExpress: '30'
    };

    const signSource = [
      `appId=${payload.appId}`, `merchantCode=${payload.merchantCode}`,
      `nonce=${payload.nonce}`, `timestamp=${payload.timestamp}`,
      `totalAmount=${payload.totalAmount}`, `outTradeNo=${payload.outTradeNo}`
    ].join('&');

    const sign = await rsaSha256Sign(privateKeyPem, signSource);
    const telebirrReq = { ...payload, sign, signType: 'SHA256withRSA' };

    await admin.from('payments').insert({
      order_id: order.id, user_id: uid, provider: 'telebirr',
      reference: merchantOrderId, amount: order.total, status: 'created', raw_request: telebirrReq
    });
    await admin.from('orders').update({ status: 'payment_pending', payment_reference: merchantOrderId }).eq('id', order.id);

    const res = await fetch(`${baseUrl}/payment/v1/merchant/preOrder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-APP-Id': appId, 'X-APP-Secret': appSecret },
      body: JSON.stringify(telebirrReq)
    });
    const data = await res.json().catch(() => ({}));
    await admin.from('payments').update({ raw_response: data }).eq('reference', merchantOrderId);

    if (!res.ok || (data.code && data.code !== '0' && data.code !== 200)) {
      return json({ error: 'telebirr_error', message: data.msg || data.message || 'Telebirr rejected the request', raw: data }, 502);
    }

    const toPayUrl = data?.data?.toPayUrl || data?.data?.payUrl || data?.toPayUrl || data?.payUrl;
    if (!toPayUrl) return json({ error: 'telebirr_no_payurl', raw: data }, 502);

    return json({ ok: true, reference: merchantOrderId, toPayUrl });
  } catch (err) {
    return json({ error: 'server_error', message: String(err) }, 500);
  }
});

function json(b: unknown, s = 200) { return new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } }); }

async function rsaSha256Sign(pem: string, data: string): Promise<string> {
  const key = await importPkcs8(pem);
  const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function importPkcs8(pem: string): Promise<CryptoKey> {
  const clean = pem.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}
