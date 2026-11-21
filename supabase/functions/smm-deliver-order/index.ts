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

  try {
    const { order_id } = await req.json().catch(() => ({}));
    if (!order_id) return json({ error: 'missing order_id' }, 400);

    const auth = req.headers.get('Authorization') ?? '';
    const supaUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: auth } } }
    );
    const { data: userData } = await supaUser.auth.getUser();
    if (!userData?.user) return json({ error: 'unauthenticated' }, 401);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Check ownership OR admin
    const { data: order } = await admin
      .from('orders')
      .select('id, user_id, status')
      .eq('id', order_id)
      .maybeSingle();

    if (!order) return json({ error: 'order not found' }, 404);

    const { data: profile } = await admin
      .from('profiles').select('role').eq('id', userData.user.id).maybeSingle();
    const isAdmin = profile?.role === 'admin';

    if (order.user_id !== userData.user.id && !isAdmin) {
      return json({ error: 'forbidden' }, 403);
    }

    if (order.status !== 'paid' && order.status !== 'processing' && order.status !== 'completed') {
      return json({ error: 'order must be paid' }, 400);
    }

    // Find all SMM items in this order without an smm_order_id
    const { data: items } = await admin
      .from('order_items')
      .select('id, product_id, quantity, target_link, smm_order_id, product:products(smm_service_id, smm_provider)')
      .eq('order_id', order_id);

    const apiUrl = Deno.env.get('SMM_API_URL');
    const apiKey = Deno.env.get('SMM_API_KEY');
    if (!apiUrl || !apiKey) {
      return json({ error: 'smm_not_configured' }, 503);
    }

    const results: any[] = [];

    for (const item of (items ?? []) as any[]) {
      const serviceId = item.product?.smm_service_id;
      if (!serviceId) continue;
      if (item.smm_order_id) {
        results.push({ item_id: item.id, skipped: 'already placed', smm_order_id: item.smm_order_id });
        continue;
      }
      if (!item.target_link) {
        results.push({ item_id: item.id, error: 'no target link' });
        continue;
      }

      const form = new FormData();
      form.append('key', apiKey);
      form.append('action', 'add');
      form.append('service', String(serviceId));
      form.append('link', item.target_link);
      form.append('quantity', String(item.quantity));

      let data: any = {};
      try {
        const res = await fetch(apiUrl, { method: 'POST', body: form });
        data = await res.json();
      } catch (e) {
        results.push({ item_id: item.id, error: 'fetch failed', message: String(e) });
        continue;
      }

      if (data?.order) {
        await admin.from('order_items').update({
          smm_order_id: String(data.order),
          smm_status: 'Pending',
          smm_last_check: new Date().toISOString()
        }).eq('id', item.id);
        results.push({ item_id: item.id, ok: true, smm_order_id: data.order });
      } else {
        await admin.from('order_items').update({
          smm_status: 'error: ' + JSON.stringify(data).slice(0, 200)
        }).eq('id', item.id);
        results.push({ item_id: item.id, error: data });
      }
    }

    return json({ ok: true, results });
  } catch (e) {
    return json({ error: 'server_error', message: String(e) }, 500);
  }
});

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), {
    status: s, headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
