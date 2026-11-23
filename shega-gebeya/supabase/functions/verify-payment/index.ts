import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization') ?? '';
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await supa.auth.getUser();
  if (!userData.user) return json({ error: 'unauthenticated' }, 401);

  const { order_id } = await req.json().catch(() => ({}));
  if (!order_id) return json({ error: 'missing order_id' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: order } = await admin.from('orders').select('id,user_id,status,payment_reference').eq('id', order_id).maybeSingle();
  if (!order) return json({ error: 'not found' }, 404);
  if (order.user_id !== userData.user.id) return json({ error: 'forbidden' }, 403);
  if (!order.payment_reference) return json({ status: order.status, verified: false, message: 'No payment initiated.' });

  const { data: payment } = await admin.from('payments').select('id,status,provider_txn_id,raw_response').eq('reference', order.payment_reference).maybeSingle();
  if (!payment) return json({ status: order.status, verified: false });
  if (payment.status === 'paid') return json({ status: 'paid', verified: true });
  return json({ status: order.status, verified: false, message: 'Awaiting Telebirr confirmation.' });
});

function json(b: unknown, s = 200) { return new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } }); }
