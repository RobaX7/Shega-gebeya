import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CBE_NAME = 'BINIYAM TADESE WORKU';
const CBE_ACCOUNT_TAIL = '0746';
const CBE_APP_ID = 'd1292e42-7400-49de-a2d3-9731caa4c819';
const CBE_APP_VER = '0a01980b-9859-1369-8198-59f403820000';

function extractCBECode(input: string): string | null {
  const s = input.trim();
  const m = s.match(/mbreciept\.cbe\.com\.et\/(v2-[A-Za-z0-9]+)/);
  if (m) return m[1];
  if (/^v2-[A-Za-z0-9]{10,40}$/.test(s)) return s;
  if (/^[A-Za-z0-9]{15,40}$/.test(s)) return `v2-${s}`;
  return null;
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader) return json({ error: 'unauthenticated' }, 401);

    const supaUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const { reference, expected_amount } = await req.json();
    if (!reference || !expected_amount) return json({ error: 'missing params' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const code = extractCBECode(String(reference));
    
    if (!code) return json({ ok: false, reason: 'That CBE link looks wrong. Please paste the full link from your SMS.' }, 200);

    const cbeUrl = `https://Mb.cbe.com.et/api/v1/transactions/public/transaction-detail/${code}`;
    let cbeRes: Response;
    try {
      cbeRes = await fetch(cbeUrl, {
        headers: {
          'Accept': 'application/json',
          'X-App-ID': CBE_APP_ID,
          'X-App-Version': CBE_APP_VER,
          'Origin': 'https://mbreciept.cbe.com.et',
          'Referer': `https://mbreciept.cbe.com.et/${code}`,
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13)',
        },
      });
    } catch (_e) {
      return json({ ok: false, reason: 'CBE is not reachable right now. Please try again in a moment.' }, 200);
    }

    if (cbeRes.status === 404) return json({ ok: false, reason: 'We could not find this CBE receipt. Please check the link.' }, 200);
    if (!cbeRes.ok) return json({ ok: false, reason: 'CBE is temporarily unavailable.' }, 200);

    const data = await cbeRes.json().catch(() => null);
    if (!data || typeof data !== 'object') return json({ ok: false, reason: 'We could not read this CBE receipt.' }, 200);

    const amount = Number(data.amountCredited ?? 0);
    const status = String(data.status ?? '').toUpperCase();
    const txnId = String(data.id ?? '').trim();
    const creditHolder = String(data.creditAccountHolder ?? '').trim();
    const creditAcct = String(data.creditAccountNo ?? '');

    if (!['COMPLETED', 'SUCCESS', 'SUCCESSFUL'].includes(status)) return json({ ok: false, reason: 'Transaction was not successful.' }, 200);
    if (!txnId) return json({ ok: false, reason: 'Could not read reference number.' }, 200);
    if (!amount) return json({ ok: false, reason: 'Could not read amount.' }, 200);

    if (Math.abs(amount - Number(expected_amount)) > 0.001) {
      return json({ ok: false, reason: `Amount sent (${amount}) does not match expected (${expected_amount}).` }, 200);
    }

    const wantName = CBE_NAME.toUpperCase();
    const gotName = creditHolder.toUpperCase();
    if (wantName !== gotName && !gotName.includes(wantName) && !wantName.includes(gotName)) {
      return json({ ok: false, reason: 'This payment was sent to a different account.' }, 200);
    }

    const acctTail = creditAcct.replace(/\D/g, '').slice(-4);
    if (acctTail !== CBE_ACCOUNT_TAIL) return json({ ok: false, reason: 'Payment sent to a different account.' }, 200);

    // Idempotent credit: one transaction records the deposit, moves the balance
    // and writes the ledger row. A replayed reference returns already_used.
    const { data: credit, error: creditErr } = await admin.rpc('credit_wallet_deposit', {
      p_user: uid,
      p_amount: amount,
      p_txn_id: txnId,
      p_reference: String(reference).slice(0, 500),
    });

    if (creditErr) {
      return json({ error: 'Deposit could not be credited. Please contact support.', detail: creditErr.message }, 500);
    }
    if (!credit?.ok) {
      if (credit?.reason === 'already_used') return json({ ok: false, reason: 'This reference was already used.' }, 200);
      return json({ ok: false, reason: 'Deposit could not be credited.' }, 200);
    }

    return json({ ok: true, transaction_id: txnId, amount, balance: credit.balance }, 200);

  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
