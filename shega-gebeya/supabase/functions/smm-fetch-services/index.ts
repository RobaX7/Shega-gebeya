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

    const apiUrl = Deno.env.get('SMM_API_URL');
    const apiKey = Deno.env.get('SMM_API_KEY');

    if (!apiUrl || !apiKey) {
      return json({
        error: 'smm_not_configured',
        message: 'Missing SMM_API_URL or SMM_API_KEY secrets'
      }, 503);
    }

    // Build fresh FormData — never read the incoming empty body
    const form = new FormData();
    form.append('key', apiKey);
    form.append('action', 'services');

    const res = await fetch(apiUrl, { method: 'POST', body: form });
    const text = await res.text();

    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return json({
        error: 'smm_bad_response',
        status: res.status,
        raw_preview: text.slice(0, 500)
      }, 502);
    }

    if (!Array.isArray(data)) {
      return json({ error: 'smm_unexpected', raw: data }, 502);
    }

    return json({ services: data, count: data.length });
  } catch (e) {
    return json({ error: 'server_error', message: String(e) }, 500);
  }
});

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), {
    status: s, headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
