// USDT on-chain verification service.
//
// The browser asks for a check; it never states the result. This function reads
// the chain, applies the rules in src/lib/usdtVerify.ts, and writes the result
// through public.p2p_usdt_apply_verification() with the service role.
//
// POST { action: 'verify', submission_id }
// POST { action: 'status', offer_id }        -> current rows for the caller
//
// Secrets: ETHERSCAN_API_KEY, TRON_API_KEY (optional), SOLANA_RPC_URL (optional).
// Deploy with verify_jwt on.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { fetchChainTx } from '../_shared/usdt-explorers.ts';
import { verifyUsdtTransfer, type ChainTx } from '../../../src/lib/usdtVerify.ts';
import type { UsdtNetwork } from '../../../src/lib/usdtChains.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const keys = {
  etherscan: Deno.env.get('ETHERSCAN_API_KEY') ?? '',
  tron: Deno.env.get('TRON_API_KEY') ?? '',
  solanaRpc: Deno.env.get('SOLANA_RPC_URL') ?? '',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await asUser.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json({ error: 'Please sign in' }, 401);

  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? 'verify');

  if (action === 'status') {
    const offerId = String(body.offer_id ?? '');
    if (!offerId) return json({ error: 'offer_id is required' }, 400);
    const { data: offer } = await admin.from('p2p_usdt_offers').select('*').eq('id', offerId).maybeSingle();
    if (!offer) return json({ error: 'Offer not found' }, 404);
    if (offer.seller_id !== user.id && offer.buyer_id !== user.id) {
      return json({ error: 'This is not your offer' }, 403);
    }
    const [{ data: settlement }, { data: submission }] = await Promise.all([
      admin.from('p2p_usdt_settlements').select('*').eq('offer_id', offerId).maybeSingle(),
      admin.from('p2p_usdt_submissions').select('*').eq('offer_id', offerId)
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    return json({ offer, settlement, submission });
  }

  if (action !== 'verify') return json({ error: 'Unknown action' }, 400);

  const submissionId = String(body.submission_id ?? '');
  if (!submissionId) return json({ error: 'submission_id is required' }, 400);

  const { data: submission } = await admin
    .from('p2p_usdt_submissions').select('*').eq('id', submissionId).maybeSingle();
  if (!submission) return json({ error: 'Submission not found' }, 404);

  const { data: offer } = await admin
    .from('p2p_usdt_offers').select('*').eq('id', submission.offer_id).maybeSingle();
  if (!offer) return json({ error: 'Offer not found' }, 404);
  if (offer.seller_id !== user.id && offer.buyer_id !== user.id) {
    return json({ error: 'This is not your offer' }, 403);
  }
  if (submission.status === 'verified' || submission.status === 'timed_out') {
    return json({ status: submission.status, code: submission.code, reason: submission.reason, unchanged: true });
  }

  const { data: settlement } = await admin
    .from('p2p_usdt_settlements').select('*').eq('offer_id', offer.id).maybeSingle();
  if (!settlement) return json({ error: 'The buyer has not added an address' }, 409);

  // Double-submit guard: the same txid may settle only one order.
  const { data: reuse } = await admin
    .from('p2p_usdt_submissions')
    .select('id')
    .eq('network', submission.network)
    .ilike('txid', submission.txid)
    .eq('status', 'verified')
    .neq('id', submission.id)
    .limit(1);
  const txidAlreadyUsed = (reuse ?? []).length > 0;

  let chainTx: ChainTx;
  try {
    chainTx = await fetchChainTx(
      submission.network as UsdtNetwork,
      submission.txid,
      settlement.address,
      keys,
    );
  } catch (err) {
    console.error('explorer failed', err);
    return json({
      status: 'pending',
      code: 'explorer_unavailable',
      reason: 'The explorer could not be reached. We will check again in a minute.',
    }, 200);
  }

  const outcome = verifyUsdtTransfer(
    {
      network: submission.network as UsdtNetwork,
      txHash: submission.txid,
      expectedAddress: settlement.address,
      expectedAmountUsdt: Number(settlement.usdt_amount),
      acceptedAt: offer.accepted_at ?? offer.created_at,
      now: new Date().toISOString(),
      previouslyVerified: submission.status === 'verified',
      txidAlreadyUsed,
    },
    chainTx,
  );

  const { data: applied, error: applyError } = await admin.rpc('p2p_usdt_apply_verification', {
    p_submission: submission.id,
    p_status: outcome.status,
    p_code: outcome.code,
    p_reason: outcome.reason,
    p_confirmations: outcome.confirmations ?? null,
    p_amount: outcome.amountUsdt ?? null,
    p_to: outcome.to ?? null,
    p_token: outcome.tokenAddress ?? null,
    p_chain_time: outcome.timestamp ?? null,
    p_detail: { chain: chainTx, outcome },
  });
  if (applyError) {
    console.error('apply failed', applyError.message);
    return json({ error: 'The result could not be saved', detail: applyError.message }, 500);
  }

  return json({ ...outcome, applied: applied ?? null });
});
