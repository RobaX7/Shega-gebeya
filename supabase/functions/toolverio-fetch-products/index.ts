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
    const supa = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: auth } } }
    );
    const { data: userData } = await supa.auth.getUser();
    if (!userData?.user) return json({ error: 'unauthenticated' }, 401);

    const { data: profile } = await supa
      .from('profiles').select('role').eq('id', userData.user.id).maybeSingle();
    if (profile?.role !== 'admin') return json({ error: 'forbidden' }, 403);

    const apiKey = Deno.env.get('TOOLVERIO_API_KEY');
    if (!apiKey) return json({ error: 'toolverio_not_configured' }, 503);

    const res = await fetch('https://api.toolverio.com/v1/products', {
      headers: { 'Authorization': 'Bearer ' + apiKey }
    });
    const data = await res.json();

    if (!res.ok || data?.ok === false) {
      return json({ error: 'toolverio_error', raw: data }, 502);
    }

    return json({ products: data.products ?? data ?? [] });
  } catch (e) {
    return json({ error: 'server_error', message: String(e) }, 500);
  }
});

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), {
    status: s, headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
