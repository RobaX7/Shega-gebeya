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

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const apiKey = Deno.env.get('TOOLVERIO_API_KEY');
    if (!apiKey) return json({ error: 'toolverio_not_configured' }, 503);

    const { data: order } = await admin
      .from('orders')
      .select('*, items:order_items(*, product:products(*))')
      .eq('id', order_id)
      .maybeSingle();

    if (!order) return json({ error: 'order not found' }, 404);
    if (!['paid', 'processing', 'completed'].includes(order.status)) {
      return json({ error: 'order must be paid' }, 400);
    }

    const toolverioItems = (order.items ?? []).filter(
      (i: any) => i.product?.toolverio_id && !i.toolverio_order_code
    );

    if (toolverioItems.length === 0) {
      return json({ ok: true, message: 'no pending toolverio items', results: [] });
    }

    const results: any[] = [];

    for (const item of toolverioItems) {
      const product = item.product;
      const fields: Record<string, string> = {};
      const required: string[] = product.toolverio_required_fields ?? [];

      for (const field of required) {
        const lower = field.toLowerCase();
        if (lower.includes('email') && order.contact_email) {
          fields[field] = order.contact_email;
        } else if (lower.includes('password') && order.contact_password) {
          fields[field] = order.contact_password;
        } else if (
          (lower.includes('link') || lower.includes('url') || lower.includes('username')) &&
          item.target_link
        ) {
          fields[field] = item.target_link;
        } else if (lower.includes('telegram') && order.contact_telegram) {
          fields[field] = '@' + order.contact_telegram;
        } else if (lower.includes('phone') && order.contact_phone) {
          fields[field] = order.contact_phone;
        } else {
          results.push({ item_id: item.id, error: `missing required field: ${field}` });
          continue;
        }
      }

      const body = {
        product_id: product.toolverio_id,
        qty: item.quantity,
        ...(Object.keys(fields).length > 0 ? { fields } : {})
      };

      let data: any = {};
      try {
        const res = await fetch('https://api.toolverio.com/v1/orders', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': item.id
          },
          body: JSON.stringify(body)
        });
        data = await res.json();
      } catch (e) {
        results.push({ item_id: item.id, error: 'fetch failed', message: String(e) });
        continue;
      }

      if (data?.ok === false) {
        await admin.from('order_items').update({
          toolverio_status: 'error: ' + (data?.error?.code ?? 'unknown')
        }).eq('id', item.id);
        results.push({ item_id: item.id, error: data?.error });
        continue;
      }

      const tvrOrder = data.order ?? data;
      await admin.from('order_items').update({
        toolverio_order_code: tvrOrder.code,
        toolverio_status: tvrOrder.status,
        toolverio_items: tvrOrder.items ?? [],
        toolverio_note: tvrOrder.note ?? null,
        toolverio_fulfilled_at: new Date().toISOString()
      }).eq('id', item.id);

      results.push({ item_id: item.id, ok: true, code: tvrOrder.code, status: tvrOrder.status });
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
