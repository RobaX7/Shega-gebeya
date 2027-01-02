import { supabase } from '@/lib/supabase';
import type { UsdtNetwork } from '@/lib/usdtChains';

/**
 * P2P USDT client calls. Every rule lives in the database or the verification
 * service; this file only passes data and shows the server's answer.
 */

export type OfferStatus =
  | 'pending' | 'accepted' | 'details_submitted' | 'verifying'
  | 'verified' | 'failed' | 'cancelled' | 'expired';

export interface P2pOffer {
  id: string;
  seller_id: string;
  buyer_id: string;
  usdt_amount: number;
  rate_etb: number;
  etb_total: number;
  status: OfferStatus;
  note: string | null;
  accepted_at: string | null;
  birr_sent_at: string | null;
  birr_reference: string | null;
  completed_at: string | null;
  failure_reason: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface P2pSettlement {
  id: string;
  offer_id: string;
  buyer_id: string;
  usdt_amount: number;
  network: UsdtNetwork;
  address: string;
  created_at: string;
  verified_at: string | null;
}

export interface P2pSubmission {
  id: string;
  offer_id: string;
  network: UsdtNetwork;
  txid: string;
  status: 'pending' | 'verified' | 'failed' | 'timed_out';
  code: string | null;
  reason: string | null;
  confirmations: number | null;
  amount_usdt: number | null;
  to_address: string | null;
  checked_at: string | null;
  attempts: number;
  created_at: string;
}

export interface P2pAuditRow {
  id: number;
  offer_id: string | null;
  actor_id: string | null;
  action: string;
  detail: Record<string, unknown>;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface P2pLimits {
  enabled: boolean;
  min_usdt: number;
  max_usdt: number;
  daily_limit_usdt: number;
  verification_timeout_hours: number;
  offer_expiry_hours: number;
  used_today_usdt: number;
  remaining_today_usdt: number;
}

/** One USDT offer as it is shown inside the chat room. */
export interface P2pChatOffer {
  id: string;
  seller_id: string;
  buyer_id: string;
  usdt_amount: number;
  rate_etb: number;
  etb_total: number;
  status: OfferStatus;
  created_at: string;
  accepted_at: string | null;
  completed_at: string | null;
  failure_reason: string | null;
  network: UsdtNetwork | null;
  address: string | null;
  settlement_amount: number | null;
  txid: string | null;
  tx_status: string | null;
  tx_reason: string | null;
}

/** A public snapshot of a counterparty, from the offer list join. */
export interface P2pProfile {
  id: string;
  full_name: string | null;
  username: string | null;
}

const fail = (error: string) => ({ error });

async function readError(error: { message?: string; context?: unknown }): Promise<string> {
  try {
    const ctx = error.context as { json?: () => Promise<unknown> } | undefined;
    if (ctx?.json) {
      const body = await ctx.json();
      if (body && typeof body === 'object' && 'error' in body) return String((body as any).error);
    }
  } catch { /* ignore */ }
  return error.message || 'Something went wrong';
}

/**
 * The audit trail records the IP. The browser cannot see its own public
 * address, so it asks once per session and sends the answer with each step.
 */
export async function deviceIp(): Promise<string | null> {
  try {
    const cached = sessionStorage.getItem('sg_usdt_ip');
    if (cached) return cached;
    const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { ip?: string };
    const ip = data.ip ?? null;
    if (ip) sessionStorage.setItem('sg_usdt_ip', ip);
    return ip;
  } catch {
    return null;
  }
}

const deviceAgent = () => (typeof navigator === 'undefined' ? null : navigator.userAgent);

export async function loadLimits(): Promise<P2pLimits | { error: string }> {
  const { data, error } = await supabase.rpc('p2p_usdt_limits');
  if (error) return fail(error.message);
  const body = data as (P2pLimits & { error?: string }) | null;
  if (!body) return fail('Limits could not be read');
  if (body.error) return fail(body.error);
  return body;
}

export async function chatOffers(conversationId: string): Promise<P2pChatOffer[]> {
  const { data } = await supabase.rpc('p2p_usdt_chat_offers', { p_conversation: conversationId });
  return (Array.isArray(data) ? data : []) as P2pChatOffer[];
}

export async function loadMyOffers(): Promise<P2pOffer[]> {
  const { data } = await supabase
    .from('p2p_usdt_offers')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  return (data as P2pOffer[] | null) ?? [];
}

export async function loadOffer(id: string): Promise<{
  offer: P2pOffer | null;
  settlement: P2pSettlement | null;
  submission: P2pSubmission | null;
  audit: P2pAuditRow[];
  profiles: Record<string, P2pProfile>;
}> {
  const { data: offer } = await supabase.from('p2p_usdt_offers').select('*').eq('id', id).maybeSingle();
  if (!offer) return { offer: null, settlement: null, submission: null, audit: [], profiles: {} };

  const [s, sub, a, p] = await Promise.all([
    supabase.from('p2p_usdt_settlements').select('*').eq('offer_id', id).maybeSingle(),
    supabase.from('p2p_usdt_submissions').select('*').eq('offer_id', id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('p2p_usdt_audit').select('*').eq('offer_id', id)
      .order('created_at', { ascending: true }),
    supabase.rpc('p2p_usdt_profiles', { p_ids: [(offer as P2pOffer).seller_id, (offer as P2pOffer).buyer_id] }),
  ]);

  const profiles: Record<string, P2pProfile> = {};
  for (const row of (Array.isArray(p.data) ? p.data : []) as P2pProfile[]) profiles[row.id] = row;

  return {
    offer: offer as P2pOffer,
    settlement: (s.data as P2pSettlement | null) ?? null,
    submission: (sub.data as P2pSubmission | null) ?? null,
    audit: (a.data as P2pAuditRow[] | null) ?? [],
    profiles,
  };
}

export async function loadProfiles(ids: string[]): Promise<Record<string, P2pProfile>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const { data } = await supabase.rpc('p2p_usdt_profiles', { p_ids: unique });
  const out: Record<string, P2pProfile> = {};
  for (const row of (Array.isArray(data) ? data : []) as P2pProfile[]) out[row.id] = row;
  return out;
}

export async function createOffer(input: {
  buyer?: string; conversationId?: string; usdtAmount: number; rateEtb: number; note?: string;
}): Promise<{ success?: boolean; offer_id?: string; error?: string }> {
  const { data, error } = await supabase.rpc('p2p_usdt_offer_create', {
    p_buyer_input: (input.buyer ?? '').trim(),
    p_usdt_amount: input.usdtAmount,
    p_rate_etb: input.rateEtb,
    p_note: input.note?.trim() || null,
    p_ip: await deviceIp(),
    p_user_agent: deviceAgent(),
    p_conversation: input.conversationId ?? null,
  });
  if (error) return fail(error.message);
  return (data ?? {}) as { success?: boolean; offer_id?: string; error?: string };
}

export async function acceptOffer(id: string, birrReference?: string) {
  const { data, error } = await supabase.rpc('p2p_usdt_offer_accept', {
    p_offer: id,
    p_birr_reference: birrReference?.trim() || null,
    p_ip: await deviceIp(),
    p_user_agent: deviceAgent(),
  });
  if (error) return fail(error.message);
  return (data ?? {}) as { success?: boolean; status?: string; error?: string };
}

export async function submitSettlement(input: {
  offerId: string; usdtAmount: number; network: UsdtNetwork; address: string;
}) {
  const { data, error } = await supabase.rpc('p2p_usdt_settlement_submit', {
    p_offer: input.offerId,
    p_usdt_amount: input.usdtAmount,
    p_network: input.network,
    p_address: input.address.trim(),
    p_ip: await deviceIp(),
    p_user_agent: deviceAgent(),
  });
  if (error) return fail(error.message);
  return (data ?? {}) as { success?: boolean; status?: string; error?: string };
}

export async function submitTx(offerId: string, txid: string) {
  const { data, error } = await supabase.rpc('p2p_usdt_tx_submit', {
    p_offer: offerId,
    p_txid: txid.trim(),
    p_ip: await deviceIp(),
    p_user_agent: deviceAgent(),
  });
  if (error) return { error: error.message, submission_id: undefined };
  return (data ?? {}) as { success?: boolean; status?: string; submission_id?: string; error?: string };
}

/** Ask the verification service to check the chain now. */
export async function verifyNow(submissionId: string) {
  const { data, error } = await supabase.functions.invoke('usdt-verify', {
    body: { action: 'verify', submission_id: submissionId },
  });
  if (error) return { status: 'pending', error: await readError(error) };
  return (data ?? {}) as { status?: string; code?: string; reason?: string; error?: string };
}

export async function cancelOffer(id: string, reason?: string) {
  const { data, error } = await supabase.rpc('p2p_usdt_offer_cancel', {
    p_offer: id,
    p_reason: reason?.trim() || null,
  });
  if (error) return fail(error.message);
  return (data ?? {}) as { success?: boolean; error?: string };
}

/* ------------------------------------------------------------------ admin -- */

export async function adminReport(from?: string, to?: string): Promise<Record<string, unknown>[]> {
  const { data } = await supabase.rpc('p2p_usdt_report', {
    p_from: from || null, p_to: to || null,
  });
  return (Array.isArray(data) ? data : []) as Record<string, unknown>[];
}

export function reportToCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const text = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}
