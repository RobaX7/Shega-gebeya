import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const { order_item_id } = await req.json().catch(() => ({}));
  if (!order_item_id) return json({ error: 'missing order_item_id' }, 400);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  // Fetch the item + product + order
  const { data: item } = await admin
    .from('order_items')
    .select('*, product:products(*), order:orders(*)')
    .eq('id', order_item_id)
    .maybeSingle();

  if (!item) return json({ error: 'item not found' }, 404);
  if (item.smm_order_id) return json({ ok: true, already_placed: true, smm_order_id: item.smm_order_id });

  const product = item.product;
  if (!product?.smm_service_id) return json({ error: 'not an SMM product' }, 400);

  const order = item.order;
  const link = order?.contact_target_link;
  if (!link) return json({ error: 'no target link' }, 400);

  const apiUrl = Deno.env.get('SMM_API_URL')!;
  const apiKey = Deno.env.get('SMM_API_KEY')!;

  const body = new FormData();
  body.append('key', apiKey);
  body.append('action', 'add');
  body.append('service', String(product.smm_service_id));
  body.append('link', link);
  body.append('quantity', String(item.quantity));

  const res = await fetch(apiUrl, { method: 'POST', body });
  const data = await res.json();

  if (!data?.order) {
    await admin.from('order_items').update({
      smm_status: 'error: ' + JSON.stringify(data).slice(0, 200)
    }).eq('id', order_item_id);
    return json({ error: 'SMM order failed', raw: data }, 502);
  }

  await admin.from('order_items').update({
    smm_order_id: String(data.order),
    smm_status: 'Pending',
    smm_last_check: new Date().toISOString()
  }).eq('id', order_item_id);

  return json({ ok: true, smm_order_id: data.order });
});

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), {
    status: s, headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
