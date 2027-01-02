import { supabase } from '@/lib/supabase';

/** Read the real message from a failed Edge Function call. */
async function readFunctionError(error: { message?: string; context?: unknown }): Promise<string | null> {
  try {
    const ctx = error.context as { json?: () => Promise<unknown>; text?: () => Promise<string> } | undefined;
    if (ctx && typeof ctx.json === 'function') {
      const body = await ctx.json();
      if (body && typeof body === 'object' && 'error' in body) {
        return String((body as { error: unknown }).error);
      }
    }
    if (ctx && typeof ctx.text === 'function') {
      const text = await ctx.text();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && 'error' in parsed) return String(parsed.error);
        } catch { /* not json */ }
      }
    }
  } catch { /* ignore */ }
  return null;
}

/**
 * The Verified Transfer catalogue and vocabulary.
 *
 * The server owns the real rules (public.transfer_asset_rules). This file only
 * gives the dropdown its labels, the price of each risk level, and the plain
 * words for the panel. Keep the two lists in step.
 */
export type AssetType =
  | 'usdt'
  | 'telegram_channel' | 'telegram_group' | 'telegram_bot'
  | 'youtube' | 'tiktok' | 'instagram' | 'game_account'
  | 'github' | 'domain' | 'discord' | 'other';

export type VerifyMethod =
  | 'telegram_channel' | 'telegram_group' | 'telegram_bot'
  | 'discord' | 'github' | 'domain' | 'youtube' | 'manual';

export interface AssetOption {
  value: AssetType;
  label: string;
  method: VerifyMethod;
  risk: 'standard' | 'high';
  /** Placeholder for the link/username field. */
  hint: string;
}

/**
 * The product picker list, in the order a buyer or seller reads it.
 * "Other (not verified)" is last: it is a normal escrow deal, not a transfer.
 */
export const ASSET_OPTIONS: AssetOption[] = [
  { value: 'usdt', label: 'USDT (P2P)', method: 'manual', risk: 'standard', hint: 'USDT amount and rate in ETB' },
  { value: 'telegram_channel', label: 'Telegram channel', method: 'telegram_channel', risk: 'standard', hint: '@channel or t.me/channel' },
  { value: 'telegram_group', label: 'Telegram group', method: 'telegram_group', risk: 'standard', hint: '@group or t.me/group' },
  { value: 'telegram_bot', label: 'Telegram bot', method: 'telegram_bot', risk: 'standard', hint: '@mybot' },
  { value: 'youtube', label: 'YouTube channel', method: 'youtube', risk: 'standard', hint: 'youtube.com/@channel' },
  { value: 'tiktok', label: 'TikTok account', method: 'manual', risk: 'high', hint: '@account' },
  { value: 'instagram', label: 'Instagram account', method: 'manual', risk: 'high', hint: '@account' },
  { value: 'game_account', label: 'Game account', method: 'manual', risk: 'high', hint: 'Game, server and account id' },
  { value: 'github', label: 'GitHub repository', method: 'github', risk: 'standard', hint: 'github.com/owner/repo' },
  { value: 'domain', label: 'Domain name', method: 'domain', risk: 'standard', hint: 'example.com' },
  { value: 'discord', label: 'Discord server', method: 'discord', risk: 'standard', hint: 'Server id or discord.gg invite' },
  { value: 'other', label: 'Other (not verified)', method: 'manual', risk: 'high', hint: 'Link or username' },
];

export const assetOption = (value?: string | null): AssetOption =>
  ASSET_OPTIONS.find((o) => o.value === value)
  ?? { value: 'other', label: 'Something else', method: 'manual', risk: 'high', hint: 'Link or username' };

/** What each check needs from each side, in one line. */
export const METHOD_HELP: Record<VerifyMethod, string> = {
  telegram_channel: 'MelaSeek bot must be an admin. It checks that the buyer Telegram id is the channel creator. The seller admin rights do not block the check.',
  telegram_group: 'MelaSeek bot must be an admin. It checks that the buyer Telegram id is the group creator. The seller admin rights do not block the check.',
  telegram_bot: 'The buyer revokes the old token in BotFather and submits the new one. MelaSeek checks it with getMe and stores it encrypted.',
  discord: 'MelaSeek bot must be in the server. It checks the owner id is the buyer and the seller has no admin role.',
  github: 'Sign in with GitHub. The API must show the buyer as owner and the seller with no access.',
  domain: 'The buyer adds a DNS TXT code. MelaSeek support also confirms the registrar transfer.',
  youtube: 'The buyer signs in with Google and support confirms the seller is removed.',
  manual: 'A code goes in the account profile. MelaSeek support reviews it by hand.',
};

/**
 * What the offer composer must ask for, per product type.
 * Only the fields the verification really uses are shown.
 */
export interface OfferFields {
  /** Placeholder for the only field the check needs (the link). */
  refLabel: string;
  /** One short line about how ownership is proven. */
  refHelp: string;
  /** Platform the seller must connect before the check can run. */
  identity: 'telegram' | 'discord' | 'github' | null;
  /** The server gives a pass or a fail, so "Send offer" waits for it. */
  autoCheck: boolean;
  /** The check needs a bot token from BotFather. */
  botToken?: boolean;
}

export const OFFER_FIELDS: Record<AssetType, OfferFields> = {
  usdt: {
    refLabel: 'USDT',
    refHelp: 'Peer-to-peer USDT. The buyer sends birr, the seller sends USDT. MelaSeek holds nothing.',
    identity: null,
    autoCheck: false,
  },
  telegram_channel: {
    refLabel: '@channel or t.me/channel',
    refHelp: 'The MelaSeek bot must be an admin of the channel. It confirms you are the creator.',
    identity: 'telegram',
    autoCheck: true,
  },
  telegram_group: {
    refLabel: '@group or t.me/group',
    refHelp: 'The MelaSeek bot must be an admin of the group. It confirms you are the creator.',
    identity: 'telegram',
    autoCheck: true,
  },
  telegram_bot: {
    refLabel: '@mybot',
    refHelp: 'Paste the bot token from BotFather. MelaSeek checks the bot and keeps the token encrypted.',
    identity: null,
    autoCheck: true,
    botToken: true,
  },
  discord: {
    refLabel: 'Server id or discord.gg invite',
    refHelp: 'The MelaSeek bot must be in the server. It confirms you are the owner.',
    identity: 'discord',
    autoCheck: true,
  },
  github: {
    refLabel: 'github.com/owner/repo',
    refHelp: 'Sign in with GitHub. The API confirms you own the repository.',
    identity: 'github',
    autoCheck: true,
  },
  domain: {
    refLabel: 'example.com',
    refHelp: 'MelaSeek support checks the registrar. The buyer adds a DNS code later.',
    identity: null,
    autoCheck: false,
  },
  youtube: {
    refLabel: 'youtube.com/@channel',
    refHelp: 'MelaSeek support checks the channel and that you are removed at hand-over.',
    identity: null,
    autoCheck: false,
  },
  tiktok: {
    refLabel: '@account',
    refHelp: 'Support reviews this by hand. TikTok can ban the account.',
    identity: null,
    autoCheck: false,
  },
  instagram: {
    refLabel: '@account',
    refHelp: 'Support reviews this by hand. Instagram can ban the account.',
    identity: null,
    autoCheck: false,
  },
  game_account: {
    refLabel: 'Game, server and account id',
    refHelp: 'Support reviews this by hand. The game can ban the account.',
    identity: null,
    autoCheck: false,
  },
  other: {
    refLabel: 'Link or username',
    refHelp: 'Normal escrow. No ownership check.',
    identity: null,
    autoCheck: false,
  },
};

/** The same normal form the server uses (public.transfer_ref_norm). */
export const refNorm = (ref: string) =>
  ref.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');

/** Run the ownership check before the offer exists. Server side only. */
export async function runOwnershipPrecheck(
  assetType: string,
  assetRef: string,
  botToken?: string,
): Promise<CheckResult> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: {
      action: 'precheck',
      asset_type: assetType,
      asset_ref: assetRef,
      ...(botToken ? { bot_token: botToken } : {}),
    },
  });
  if (error) {
    const body = await readFunctionError(error);
    return { error: body || error.message };
  }
  return (data ?? {}) as CheckResult;
}

export const STATUS_COPY: Record<string, string> = {
  ownership_pending: 'Waiting for ownership proof',
  ownership_failed: 'Ownership not proven yet',
  ownership_expired: 'Ownership window closed',
  ownership_verified: 'Ownership verified — ready to pay',
  transfer_pending: 'Waiting for the transfer check',
  transfer_verified: 'Transfer verified',
  review_window: 'Review window — check it now',
  release_due: 'Release due — needs a fresh check',
  released: 'Paid to the seller',
  refunded: 'Refunded to the buyer',
  held: 'Held for MelaSeek support',
  admin_approved: 'Confirmed by MelaSeek support',
  disputed: 'Disputed — funds frozen',
};

export interface TransferRow {
  id: string;
  deal_id: string;
  seller_user: string | null;
  buyer_user: string | null;
  asset_type: string;
  asset_label: string | null;
  asset_ref: string;
  proof_note: string | null;
  proof_url: string | null;
  method: VerifyMethod;
  risk: 'standard' | 'high';
  status: string;
  ownership_deadline: string | null;
  transfer_deadline: string | null;
  review_deadline: string | null;
  ownership_verified_at: string | null;
  transfer_verified_at: string | null;
  review_started_at: string | null;
  last_check: { reason?: string; manual?: boolean } | null;
  last_check_at: string | null;
  risk_ack_seller: boolean;
  risk_ack_buyer: boolean;
  admin_note: string | null;
  asset_chat_id?: number | null;
  asset_chat_title?: string | null;
  verified_creator_id?: number | null;
  release_due_at?: string | null;
  seller_telegram_id?: number | null;
  buyer_telegram_id?: number | null;
  buyer_tg_username?: string | null;
  buyer_tg_name?: string | null;
  buyer_locked_at?: string | null;
  buyer_creator_seen_at?: string | null;
  bot_removed_at?: string | null;
  seller_accepted_at?: string | null;
}

export interface IdentityLink {
  provider: 'telegram' | 'discord' | 'github' | 'google';
  external_id: string;
  display_name: string | null;
}

/** Human text for how long a step may take. */
export function deadlineText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 'ended';
  const hours = Math.floor(ms / 3600000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
  const mins = Math.max(1, Math.floor(ms / 60000));
  return hours > 0 ? `${hours}h ${mins % 60}m left` : `${mins}m left`;
}

/** DNS record the buyer must add for a domain transfer. Mirrors the server. */
export const domainChallenge = (dealId: string) =>
  `melaseek-transfer=${dealId.replace(/-/g, '').slice(0, 16)}`;

export async function loadTransfer(dealId: string): Promise<TransferRow | null> {
  const { data } = await supabase
    .from('transfer_offers')
    .select('*')
    .eq('deal_id', dealId)
    .maybeSingle();
  return (data as TransferRow | null) ?? null;
}

export async function loadIdentities(userId: string): Promise<Record<string, IdentityLink>> {
  const { data } = await supabase
    .from('transfer_identity_links')
    .select('provider,external_id,display_name')
    .eq('user_id', userId);
  const out: Record<string, IdentityLink> = {};
  for (const row of (data as IdentityLink[]) ?? []) out[row.provider] = row;
  return out;
}

export interface ChatInfo {
  title: string;
  link: string;
  photo_url: string;
  joined: boolean;
  buyer_locked: boolean;
  buyer_telegram_id?: number | null;
  buyer_tg_username?: string | null;
  error?: string;
}

/** Channel name, open link, photo and live membership for this deal. */
export async function loadChatInfo(dealId: string): Promise<ChatInfo> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'chat_info', deal_id: dealId },
  });
  if (error) {
    const body = await readFunctionError(error);
    return { title: '', link: '', photo_url: '', joined: false, buyer_locked: false, error: body || error.message };
  }
  return (data ?? { error: 'The server did not answer' }) as ChatInfo;
}

export interface CheckResult {
  passed?: boolean;
  manual?: boolean;
  /** Telegram only: the MelaSeek bot is an admin of the channel. */
  bot_admin?: boolean | null;
  needs_token?: boolean;
  stage?: string;
  reason?: string;
  error?: string;
}

/** Ask the server to run the check for the current stage. */
export async function runTransferCheck(dealId: string, botToken?: string): Promise<CheckResult> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { deal_id: dealId, ...(botToken ? { bot_token: botToken } : {}) },
  });
  if (error) return { error: error.message };
  return (data ?? {}) as CheckResult;
}

/** Store an OAuth identity (Discord, GitHub, Google) that is already linked. */
export async function startTelegramLink(username: string) {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'telegram_link_start', username },
  });
  if (error) return { error: error.message } as { error: string };
  return data as { success?: boolean; id?: string; code?: string; claimed_username?: string; expires_at?: string; deep_link?: string; bot_username?: string; error?: string };
}

export async function telegramLinkStatus(id: string) {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'telegram_link_status', id },
  });
  if (error) return { error: error.message } as { error: string };
  return data as { id?: string; status?: string; reason?: string | null; expires_at?: string; claimed_username?: string; tg_username?: string | null; error?: string };
}

export async function unlinkTelegram() {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'telegram_unlink' },
  });
  if (error) return { error: error.message } as { error: string };
  return data as { success?: boolean; error?: string };
}

export async function linkOauthIdentity(provider: 'discord' | 'github' | 'google') {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'link_identity', provider },
  });
  if (error) return { error: error.message } as { error: string };
  return data as { success?: boolean; external_id?: string; display_name?: string; error?: string };
}

/** The MelaSeek verification bot. No Login Widget, so no domain setup. */
export const TELEGRAM_BOT_USERNAME =
  (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || 'MelaSeek_verify_bot';

export interface VerifyStart {
  id: string;
  code: string;
  expires_at: string;
  chat_title: string;
  bot_username: string;
  deep_link: string;
  manual_command: string;
  /** The saved draft this code belongs to (composer only). */
  draft_id?: string | null;
}

/**
 * A draft of the offer composer, kept on the server.
 *
 * The composer writes this as soon as verification starts, so opening
 * Telegram, closing the app or reloading the page cannot lose the work.
 */
export interface DraftRow {
  id: string;
  conversation_id: string;
  side: 'selling' | 'buying';
  asset_type: AssetType;
  asset_ref: string;
  title: string | null;
  amount: number | null;
  note: string | null;
  delivery_days: number | null;
  product_id: string | null;
  counter_of: string | null;
  verified: boolean;
  verify_code_id: string | null;
  code: string | null;
  expires_at: string | null;
  chat_title: string | null;
  verification: 'pending' | 'opened' | 'used' | 'failed' | 'expired' | null;
  updated_at: string;
}

export interface DraftInput {
  conversationId: string;
  side: 'selling' | 'buying';
  assetType: string;
  assetRef: string;
  title?: string;
  amount?: string;
  note?: string;
  deliveryDays?: string;
  productId?: string;
  counterOf?: string | null;
}

/** Read my own draft in this chat, or null. The other side never sees it. */
export async function loadOfferDraft(conversationId: string): Promise<DraftRow | null> {
  const { data, error } = await supabase.rpc('transfer_draft_get', { p_conversation: conversationId });
  if (error) return null;
  return (data as DraftRow | null) ?? null;
}

/** Save (or update) my draft. One draft per chat: the second call updates it. */
export async function saveOfferDraft(d: DraftInput): Promise<{ id: string } | { error: string }> {
  const amount = Number(d.amount);
  const days = Number(d.deliveryDays);
  const { data, error } = await supabase.rpc('transfer_draft_save', {
    p_conversation: d.conversationId,
    p_side: d.side,
    p_asset_type: d.assetType,
    p_asset_ref: d.assetRef.trim(),
    p_title: d.title?.trim() || null,
    p_amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    p_note: d.note?.trim() || null,
    p_delivery_days: Number.isFinite(days) && days > 0 ? Math.floor(days) : null,
    p_product_id: d.productId || null,
    p_counter_of: d.counterOf || null,
  });
  if (error) return { error: error.message };
  const res = (data ?? {}) as { id?: string; error?: string };
  if (res.error) return { error: res.error };
  if (!res.id) return { error: 'The draft was not saved' };
  return { id: res.id };
}

/** My own Cancel. This is the only way a draft is removed, besides sending. */
export async function cancelOfferDraft(id: string): Promise<{ success?: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('transfer_draft_cancel', { p_id: id });
  if (error) return { error: error.message };
  return (data ?? {}) as { success?: boolean; error?: string };
}

export interface VerifyStatus {
  id?: string;
  status?: 'pending' | 'opened' | 'used' | 'failed' | 'expired';
  reason?: string | null;
  expires_at?: string;
  chat_title?: string;
  role?: 'seller' | 'buyer';
  error?: string;
}

/**
 * Ask the server for a single-use code. The server already checked that the
 * bot can read the chat, so a code never arrives for a chat the bot cannot see.
 */
export async function startTelegramVerify(args: {
  role: 'seller' | 'buyer';
  dealId?: string;
  assetType?: string;
  assetRef?: string;
  /** The saved composer draft this code is for. */
  draftId?: string;
}): Promise<VerifyStart | { error: string }> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: {
      action: 'start_verify',
      role: args.role,
      ...(args.dealId ? { deal_id: args.dealId } : {}),
      ...(args.assetType ? { asset_type: args.assetType } : {}),
      ...(args.assetRef ? { asset_ref: args.assetRef } : {}),
      ...(args.draftId ? { draft_id: args.draftId } : {}),
    },
  });
  if (error) {
    const body = await readFunctionError(error);
    return { error: body || error.message } as { error: string };
  }
  return (data ?? { error: 'The server did not answer' }) as VerifyStart | { error: string };
}

/** Read the state of my own code. Never returns the code. */
export async function verifyCodeStatus(id: string): Promise<VerifyStatus> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'verify_status', id },
  });
  if (error) return { error: error.message };
  return (data ?? {}) as VerifyStatus;
}

/**
 * Buyer release. The server looks at the channel again right before the money
 * moves. If anything is uncertain the transfer is held for MelaSeek support.
 */
export interface ReleaseResult {
  success?: boolean;
  message?: string;
  error?: string;
  held?: boolean;
}

export interface ChannelStats {
  title: string | null;
  is_public: boolean;
  subscribers: number | null;
  /** Average views of posts from the last 7 days (posts under 24 hours old are left out). */
  average_views: number | null;
  /** Change of the 7-day average against the previous 7 days. Negative means down. */
  views_change_7d: number | null;
  views_change_percent_7d: number | null;
  /** Average views of the last 20 posts (posts under 24 hours old are left out). */
  average_views_20: number | null;
  /** How many posts are in that average. */
  average_views_20_count: number;
  views_percent: number | null;
  posts_per_week: number | null;
  posts_last_7d: number;
  posts_prev_7d: number;
  last_post_at: string | null;
  created_at: string | null;
  recent_posts: Array<{ text: string | null; at: string | null; views: number | null }>;
  chart_posts: Array<{ at: string | null; views: number | null }>;
  sampled_posts: number;
  updated_at: string | null;
  subscriber_trend: {
    days: number;
    first: number;
    last: number;
    change: number;
    change_percent: number | null;
    since: string;
  } | null;
  reason?: string | null;
  error?: string;
}

/** The channel card the buyer reads before paying. Server numbers only. */
export async function loadChannelStats(dealId: string): Promise<ChannelStats | { error: string }> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'chat_stats', deal_id: dealId },
  });
  if (error) {
    const body = await readFunctionError(error);
    return { error: body || error.message };
  }
  return (data ?? { error: 'The server did not answer' }) as ChannelStats | { error: string };
}

/**
 * Start the normal checkout for this deal. The money goes into escrow for the
 * deal, never to the seller, and the deal is marked paid only after the server
 * verifies the payment.
 */
export async function startDealCheckout(dealId: string): Promise<{ order_id: string } | { error: string }> {
  const { data, error } = await supabase.rpc('deal_checkout_start', { p_deal: dealId });
  if (error) return { error: error.message };
  const res = (data ?? {}) as { order_id?: string; error?: string };
  if (res.error) return { error: res.error };
  if (!res.order_id) return { error: 'The payment page could not be opened' };
  return { order_id: res.order_id };
}

/** The seller accepts a buyer's offer. The server refuses the sender. */
export async function acceptTransferOffer(dealId: string): Promise<{ success?: boolean; error?: string; message?: string }> {
  const { data, error } = await supabase.rpc('transfer_accept_offer', { p_deal: dealId });
  if (error) return { error: error.message };
  return (data ?? {}) as { success?: boolean; error?: string; message?: string };
}

export async function releaseVerifiedTransfer(dealId: string): Promise<ReleaseResult> {
  const { data, error } = await supabase.functions.invoke('transfer-verify', {
    body: { action: 'release', deal_id: dealId },
  });
  if (error) {
    const body = await readFunctionError(error);
    return { error: body || error.message };
  }
  return (data ?? {}) as ReleaseResult;
}
