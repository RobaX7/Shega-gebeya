import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

serve(async (req) => {
  try {
    if (req.method !== 'POST') return new Response('method', { status: 405 });
    const raw = await req.text();
    let payload: any = {};
    try { payload = JSON.parse(raw); } catch {}

    const reference = payload.outTradeNo || payload.merchantOrderId || payload.out_trade_no || payload.reference;
    const status = (payload.tradeStatus || payload.status || payload.result || '').toString().toUpperCase();
    const txnId = payload.tradeNo || payload.transactionId || payload.txnId || null;

    if (!reference) return new Response(JSON.stringify({ error: 'no reference' }), { status: 400 });

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: existing } = await admin.from('payments').select('id,status,order_id').eq('reference', reference).maybeSingle();
    if (!existing) return new Response(JSON.stringify({ error: 'unknown reference' }), { status: 404 });
    if (existing.status === 'paid') return new Response('ok');

    const isPaid = ['SUCCESS', 'SUCCESSFUL', 'PAID', 'COMPLETED', '0', '00', '200'].includes(status);

    await admin.from('payments').update({ status: isPaid ? 'paid' : 'failed', provider_txn_id: txnId, raw_response: payload }).eq('id', existing.id);
    if (!isPaid) return new Response('ok');

    await admin.from('orders').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', existing.order_id);
    await admin.rpc('deliver_order', { p_order: existing.order_id });
    return new Response('ok');
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
