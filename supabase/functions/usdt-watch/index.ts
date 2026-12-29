// Re-check scheduled for USDT submissions that are still pending.
//
// Called by pg_cron every minute. It also expires stale offers and submissions
// that passed the configured timeout. It never pays, refunds or moves funds.
//
// Call with the service role key only (verify_jwt on).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { fetchChainTx } from '../_shared/usdt-explorers.ts';
import { verifyUsdtTransfer, type ChainTx } from '../../../src/lib/usdtVerify.ts';
import type { UsdtNetwork } from '../../../src/lib/usdtChains.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const keys = {
  etherscan: Deno.env.get('ETHERSCAN_API_KEY') ?? '',
  tron: Deno.env.get('TRON_API_KEY') ?? '',
  solanaRpc: Deno.env.get('SOLANA_RPC_URL') ?? '',
};

type Due = {
  submission_id: string;
  offer_id: string;
  seller_id: string;
  network: string;
  txid: string;
  address: string;
  expected_amount: number;
  accepted_at: string;
  attempts: number;
  created_at: string;
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  const jwtRole = (() => {
    try {
      const part = auth.replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
      const raw = part.replace(/-/g, '+').replace(/_/g, '/');
      const padded = raw.padEnd(Math.ceil(raw.length / 4) * 4, '=');
      return JSON.parse(atob(padded))?.role ?? null;
    } catch {
      return null;
    }
  })();
  if (!SERVICE_KEY || (auth !== `Bearer ${SERVICE_KEY}` && jwtRole !== 'service_role')) {
    return json({ error: 'forbidden' }, 403);
  }

  const expire = await admin.rpc('p2p_usdt_expire');

  const { data, error } = await admin.rpc('p2p_usdt_due_checks', { p_limit: 10 });
  if (error) {
    console.error('due_checks failed', error.message);
    return json({ error: 'The due list failed', detail: error.message }, 500);
  }
  const due = (Array.isArray(data) ? data : []) as Due[];

  let checked = 0;
  let verified = 0;
  let pending = 0;
  let failed = 0;

  for (const row of due) {
    let chainTx: ChainTx;
    try {
      chainTx = await fetchChainTx(row.network as UsdtNetwork, row.txid, row.address, keys);
    } catch (err) {
      console.error('explorer failed', row.submission_id, err);
      await admin.from('p2p_usdt_submissions')
        .update({ next_check_at: new Date(Date.now() + 60_000).toISOString(), checked_at: new Date().toISOString(), attempts: row.attempts + 1 })
        .eq('id', row.submission_id);
      continue;
    }

    const outcome = verifyUsdtTransfer(
      {
        network: row.network as UsdtNetwork,
        txHash: row.txid,
        expectedAddress: row.address,
        expectedAmountUsdt: Number(row.expected_amount),
        acceptedAt: row.accepted_at,
        now: new Date().toISOString(),
      },
      chainTx,
    );

    const { error: applyError } = await admin.rpc('p2p_usdt_apply_verification', {
      p_submission: row.submission_id,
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
      console.error('apply failed', row.submission_id, applyError.message);
      continue;
    }

    checked += 1;
    if (outcome.status === 'verified') verified += 1;
    else if (outcome.status === 'pending') pending += 1;
    else failed += 1;
  }

  return json({
    ok: true,
    due: due.length,
    checked,
    verified,
    pending,
    failed,
    expire: expire.data ?? null,
  });
});
