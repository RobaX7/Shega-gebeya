// Keep imported Toolverio products in step with the provider: stock, price and
// availability. The admin's discount always wins.
//
// This used to rewrite `price` and `compare_at_price` on every run (every five
// minutes), so a discount set in Admin > Discounts was replaced by the provider
// price a few minutes later and the badge dropped back to 0%. Now a product
// that carries a live discount (compare_at_price above price) keeps its price
// and its "was" price; only stock and availability are refreshed.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

type LocalProduct = {
  id: string;
  toolverio_id: string | null;
  price: number | null;
  compare_at_price: number | null;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const apiKey = Deno.env.get('TOOLVERIO_API_KEY');
    if (!apiKey) return json({ error: 'toolverio_not_configured' }, 503);

    const { data: config } = await admin
      .from('toolverio_config')
      .select('*')
      .eq('id', 'main')
      .single();
    const rate = Number(config?.etb_per_usdt ?? 161);
    const markup = Number(config?.markup_pct ?? 40);

    const res = await fetch('https://api.toolverio.com/v1/products', {
      headers: { Authorization: 'Bearer ' + apiKey }
    });
    const data = await res.json();
    if (!data.products) return json({ error: 'no_products_in_api' }, 502);

    const tvrMap = new Map<string, any>();
    for (const p of data.products) tvrMap.set(p.id, p);

    const { data: localProducts } = await admin
      .from('products')
      .select('id, toolverio_id, price, compare_at_price')
      .not('toolverio_id', 'is', null);

    let updated = 0;
    let disabled = 0;
    let discounted = 0;

    for (const lp of (localProducts ?? []) as LocalProduct[]) {
      const tvr = lp.toolverio_id ? tvrMap.get(lp.toolverio_id) : null;
      if (!tvr) continue;

      const etbPrice = tvr.unit_price * rate * (1 + markup / 100);
      const newStock = tvr.stock ?? (tvr.in_stock ? 9999 : 0);
      const shouldBeActive = !!tvr.in_stock;
      if (!shouldBeActive) disabled++;

      const price = Number(lp.price) || 0;
      const compare = Number(lp.compare_at_price) || 0;
      const liveDiscount = compare > price && price > 0;

      const patch: Record<string, unknown> = {
        stock: newStock,
        is_active: shouldBeActive
      };

      if (liveDiscount) {
        // A discount is a decision the admin made. The sync must not undo it.
        discounted++;
      } else {
        patch.price = Number(etbPrice.toFixed(2));
      }

      await admin.from('products').update(patch).eq('id', lp.id);
      updated++;
    }

    return json({ ok: true, updated, disabled, discounted });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), {
    status: s,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
