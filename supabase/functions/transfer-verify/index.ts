// Verified Transfer checks. Every decision here is server side: the browser can
// ask for a check, but it cannot claim the result. Results are written with the
// service role through public.transfer_record_check().
//
// Actions
//   { deal_id }                        -> run the check for the current stage
//   { deal_id, bot_token }             -> Telegram-bot token path only
//   { action: 'link_identity', provider, external_id, display_name }
//   { action: 'start_verify', deal_id | asset_type+asset_ref, role }
//        -> single-use Telegram bot code (10 min) + t.me deep link
//   { action: 'verify_status', id }    -> status of the caller's own code
//   { action: 'release', deal_id }     -> live ownership re-check, then pay
//   { action: 'setup_webhook' }        -> admin: register the bot webhook
//   { action: 'usdt', network, txid, address } (feature flagged OFF)
//
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, DISCORD_BOT_TOKEN,
// GITHUB_TOKEN, TRANSFER_SECRET (AES key for stored bot tokens).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const TG_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TG_BOT_USERNAME = Deno.env.get('TELEGRAM_BOT_USERNAME') ?? '';
const DISCORD_BOT_TOKEN = Deno.env.get('DISCORD_BOT_TOKEN') ?? '';
const GITHUB_TOKEN = Deno.env.get('GITHUB_TOKEN') ?? '';
const TRANSFER_SECRET = Deno.env.get('TRANSFER_SECRET') ?? '';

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

// ---------------------------------------------------------------- crypto ----
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function aesKey(): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(TRANSFER_SECRET || 'unset-secret'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptSecret(plain: string): Promise<string> {
  const key = await aesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain));
  return `${b64(iv)}.${b64(new Uint8Array(buf))}`;
}

async function decryptSecret(stored: string): Promise<string | null> {
  try {
    const [ivPart, body] = stored.split('.');
    const key = await aesKey();
    const buf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(ivPart) },
      key,
      unb64(body),
    );
    return dec.decode(buf);
  } catch {
    return null;
  }
}

// Never keep a password or a 2FA code. Tokens are the only secret accepted,
// and only for the Telegram-bot transfer path.
function looksLikePassword(value: string) {
  return /\b(2fa|otp|password|passcode|seed phrase)\b/i.test(value);
}

// ---------------------------------------------------------------- helpers ---
const trunc = (value: unknown, max = 300) =>
  typeof value === 'string' ? value.slice(0, max) : value;

// Shared Telegram helpers for transfer-verify and the bot webhook.
// The bot token stays on the server. Nothing here is reachable from a browser.

const TG_BOT = (token: string, method: string) =>
  `https://api.telegram.org/bot${token}/${method}`;

async function tgCallRaw(
  token: string,
  method: string,
  body: Record<string, unknown> = {},
): Promise<{ ok: boolean; data: any }> {
  if (!token) return { ok: false, data: null };
  try {
    const res = await fetch(TG_BOT(token, method), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok && data?.ok === true, data };
  } catch {
    return { ok: false, data: null };
  }
}

/** t.me link, @name, or a numeric chat id -> what the Bot API accepts. */
function telegramTarget(ref: string): string | null {
  const raw = (ref ?? '').trim();
  if (!raw) return null;
  if (/^-?\d{5,}$/.test(raw)) return raw;
  const link = raw.match(/t\.me\/(?:joinchat\/)?([A-Za-z0-9_+-]{3,})/i);
  const name = link ? link[1] : raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return null;
  return `@${name}`;
}

interface ChatFacts {
  ok: boolean;
  chatId: number | null;
  title: string | null;
  username: string | null;
  creatorId: number | null;
  adminIds: string[];
  error?: string;
}

/** Read the chat and its admin list. The creator id is the numeric proof. */
async function readChatAdmins(
  token: string,
  chat: string | number,
): Promise<ChatFacts> {
  const facts: ChatFacts = {
    ok: false, chatId: null, title: null, username: null,
    creatorId: null, adminIds: [],
  };
  const info = await tgCallRaw(token, 'getChat', { chat_id: chat });
  if (!info.ok) {
    facts.error = 'The MelaSeek bot cannot see that chat. Add @MelaSeek_verify_bot as an admin first.';
    return facts;
  }
  const result = info.data.result as {
    id: number; title?: string; username?: string;
  };
  facts.chatId = result.id;
  facts.title = result.title ?? result.username ?? String(result.id);
  facts.username = result.username ?? null;

  const admins = await tgCallRaw(token, 'getChatAdministrators', { chat_id: result.id });
  if (!admins.ok) {
    facts.error = 'The bot is not an admin of that chat, so the member list cannot be read.';
    return facts;
  }
  const list = (admins.data.result ?? []) as Array<{
    status: string; user: { id: number };
  }>;
  facts.adminIds = list.map((a) => String(a.user.id));
  facts.creatorId = list.find((a) => a.status === 'creator')?.user.id ?? null;
  facts.ok = true;
  return facts;
}

/** True when the bot itself is an admin or the creator of the chat. */
async function botIsAdmin(
  token: string,
  chatId: number,
  botId: number | null,
): Promise<boolean> {
  if (!botId) return false;
  const member = await tgCallRaw(token, 'getChatMember', {
    chat_id: chatId, user_id: botId,
  });
  const status = member.data?.result?.status as string | undefined;
  return status === 'administrator' || status === 'creator';
}

/** A secret the bot webhook URL can carry, derived from the bot token. */
async function webhookSecret(token: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

async function sendMessage(
  token: string,
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  await tgCallRaw(token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function editMessage(
  token: string,
  chatId: number,
  messageId: number,
  text: string,
): Promise<void> {
  await tgCallRaw(token, 'editMessageText', {
    chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
  });
}

async function answerCallback(
  token: string,
  id: string,
  text: string,
  alert = false,
): Promise<void> {
  await tgCallRaw(token, 'answerCallbackQuery', {
    callback_query_id: id, text: text.slice(0, 190), show_alert: alert,
  });
}

const html = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const tgCall = (method: string, body: Record<string, unknown>, token = TG_BOT_TOKEN) =>
  tgCallRaw(token, method, body);

function discordGuildId(ref: string): string | null {
  const raw = ref.trim();
  if (/^\d{15,25}$/.test(raw)) return raw;
  const m = raw.match(/discord(?:app)?\.com\/(?:channels|invite)\/(\d{15,25})/i)
    || raw.match(/discord\.gg\/([A-Za-z0-9-]+)/i);
  if (m && /^\d{15,25}$/.test(m[1])) return m[1];
  return null;
}

function githubRepo(ref: string): { owner: string; repo: string } | null {
  const clean = ref.trim().replace(/\.git$/, '');
  const m = clean.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i)
    || clean.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

async function gh(path: string) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'melaseek-transfer-verify',
      ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function readIdentity(userId: string, provider: string) {
  const { data } = await admin
    .from('transfer_identity_links')
    .select('external_id, display_name')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();
  return data as { external_id: string; display_name: string | null } | null;
}

async function isAdminUser(userId: string): Promise<boolean> {
  const { data } = await admin.rpc('is_admin', { uid: userId });
  return data === true;
}

async function saveIdentity(userId: string, provider: string, externalId: string, display: string | null) {
  const { data, error } = await admin.rpc('transfer_link_identity', {
    p_user: userId,
    p_provider: provider,
    p_external_id: String(externalId),
    p_display: display,
  });
  if (error) return { error: error.message };
  return data as { success?: boolean; error?: string };
}

type Transfer = {
  id: string;
  deal_id: string;
  seller_user: string;
  buyer_user: string;
  asset_type: string;
  asset_ref: string;
  method: string;
  risk: string;
  status: string;
  ownership_verified_at: string | null;
  transfer_verified_at: string | null;
  asset_chat_id?: number | null;
  asset_chat_title?: string | null;
  seller_telegram_id?: number | null;
  buyer_telegram_id?: number | null;
  buyer_locked_at?: string | null;
  buyer_creator_seen_at?: string | null;
  bot_removed_at?: string | null;
  seller_accepted_at?: string | null;
};

/** Same normal form as public.transfer_ref_norm(). */
const refNorm = (ref: string) =>
  ref.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');

const fail = (reason: string, extra: Record<string, unknown> = {}) => ({
  passed: false,
  manual: false,
  reason,
  ...extra,
});
const pass = (reason: string, extra: Record<string, unknown> = {}) => ({
  passed: true,
  manual: false,
  reason,
  ...extra,
});
const manual = (reason: string) => ({ passed: false, manual: true, reason });

/** Is the MelaSeek bot an admin of this chat? Used by the composer step 2. */
async function telegramBotIsAdmin(assetRef: string): Promise<boolean | null> {
  if (!TG_BOT_TOKEN) return null;
  const target = telegramTarget(assetRef);
  if (!target) return null;
  const chat = await tgCall('getChat', { chat_id: target });
  if (!chat.ok) return false;
  const admins = await tgCall('getChatAdministrators', { chat_id: chat.data.result.id });
  if (!admins.ok) return false;
  const me = await tgCall('getMe', {});
  const botId = me.data?.result?.id;
  if (!botId) return null;
  const list = (admins.data.result ?? []) as Array<{ user: { id: number } }>;
  return list.some((a) => String(a.user.id) === String(botId));
}

// --------------------------------------------------- channel statistics -----
// Everything here is read, never estimated. A number the server cannot get is
// returned as null, and the card says "Not available". MelaSeek never guesses
// views and never claims to detect fake followers.

const stripTags = (value: string) => value
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#0?39;/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

/** "12.3K" -> 12300. Anything unreadable is null, never 0. */
function parseViews(text: string | null): number | null {
  if (!text) return null;
  const m = text.trim().match(/^([\d.,]+)\s*([KMB]?)$/i);
  if (!m) return null;
  const unit = (m[2] || '').toUpperCase();
  const scale = unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'B' ? 1e9 : 1;
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * scale);
}

interface PagePost { at: string | null; views: number | null; text: string | null }

/** Read the public web preview of a channel: t.me/s/<name>. */
function parseChannelPage(page: string): PagePost[] {
  const out: PagePost[] = [];
  const blocks = page.split('tgme_widget_message_wrap');
  for (const block of blocks.slice(1)) {
    const at = block.match(/<time[^>]+datetime="([^"]+)"/i)?.[1] ?? null;
    const views = parseViews(block.match(/tgme_widget_message_views[^>]*>([^<]+)</i)?.[1] ?? null);
    const raw = block.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? null;
    const text = raw ? stripTags(raw).slice(0, 160) : null;
    out.push({ at, views, text: text || null });
  }
  return out;
}

const emptyStats = (reason: string) => ({
  title: null, is_public: false, subscribers: null, average_views: null,
  views_change_7d: null, views_change_percent_7d: null, average_views_20: null,
  average_views_20_count: 0,
  views_percent: null, posts_per_week: null, posts_last_7d: 0, posts_prev_7d: 0,
  last_post_at: null, created_at: null,
  recent_posts: [] as PagePost[], chart_posts: [] as PagePost[], sampled_posts: 0,
  updated_at: null, subscriber_trend: null, reason,
});

async function channelStats(dealId: string): Promise<Record<string, unknown>> {
  const { data: t } = await admin
    .from('transfer_offers')
    .select('asset_chat_id, asset_ref, asset_chat_title, method, ownership_verified_at')
    .eq('deal_id', dealId)
    .maybeSingle();
  if (!t) return emptyStats('This deal has no channel.');
  if (t.method !== 'telegram_channel' && t.method !== 'telegram_group') {
    return emptyStats('Statistics are only for Telegram channels and groups.');
  }
  if (!t.ownership_verified_at) {
    return emptyStats('Statistics are available after the seller accepts the offer.');
  }
  const target = t.asset_chat_id ? String(t.asset_chat_id) : telegramTarget(String(t.asset_ref ?? ''));
  if (!target || !TG_BOT_TOKEN) return emptyStats('The channel could not be read.');

  const chat = await tgCall('getChat', { chat_id: target });
  if (!chat.ok) return emptyStats('The MelaSeek bot cannot read this channel right now.');
  const chatId = Number(chat.data.result.id);
  const username = chat.data.result.username as string | undefined;
  const title = String(chat.data.result.title ?? username ?? chatId);

  // Ten minute cache: the numbers stay fresh and Telegram is not hammered.
  const { data: cached } = await admin
    .from('transfer_chat_stats')
    .select('payload, fetched_at')
    .eq('chat_id', chatId)
    .maybeSingle();
  if (cached && Date.now() - new Date(String(cached.fetched_at)).getTime() < 10 * 60 * 1000) {
    return { ...(cached.payload as Record<string, unknown>), cached: true };
  }

  const count = await tgCall('getChatMemberCount', { chat_id: chatId });
  const subscribers = count.ok ? Number(count.data.result) : null;

  let posts: PagePost[] = [];
  const isPublic = !!username;
  if (username) {
    try {
      const res = await fetch(`https://t.me/s/${username}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MelaSeekStats/1.0)' },
      });
      if (res.ok) posts = parseChannelPage(await res.text());
    } catch { /* leave the page numbers empty */ }
  }

  // Oldest first, newest 20 only.
  const timed = posts
    .filter((p) => !!p.at && Number.isFinite(new Date(String(p.at)).getTime()))
    .sort((a, b) => new Date(String(a.at)).getTime() - new Date(String(b.at)).getTime());
  const sample = timed.slice(-20);

  const now = Date.now();
  const day = 86400000;
  // Posts younger than 24 hours are left out of every average: their view
  // count is still growing and would skew the numbers.
  const mature = sample.filter((p) => now - new Date(String(p.at)).getTime() >= day);
  const matureViews = mature.filter((p) => p.views !== null);

  const avgOf = (rows: PagePost[]) => {
    const vr = rows.filter((p) => p.views !== null);
    if (vr.length === 0) return null;
    return Math.round(vr.reduce((sum, p) => sum + Number(p.views), 0) / vr.length);
  };

  // Last 7 days (24h to 7d old) and the 7 days before that.
  const last7 = mature.filter((p) => now - new Date(String(p.at)).getTime() <= 7 * day);
  const prev7 = mature.filter((p) => {
    const age = now - new Date(String(p.at)).getTime();
    return age > 7 * day && age <= 14 * day;
  });
  const avg7 = avgOf(last7);
  const avgPrev7 = avgOf(prev7);
  const change7 = (avg7 !== null && avgPrev7 !== null) ? (avg7 - avgPrev7) : null;
  const changePct7 = (change7 !== null && avgPrev7 && avgPrev7 > 0)
    ? Math.round((change7 / avgPrev7) * 1000) / 10
    : null;
  const avg20 = avgOf(mature);

  const viewsPercent = avg7 !== null && subscribers && subscribers > 0
    ? Math.round((avg7 / subscribers) * 1000) / 10
    : null;

  let postsPerWeek: number | null = null;
  if (sample.length >= 2) {
    const newest = new Date(String(sample[sample.length - 1].at)).getTime();
    const oldest = new Date(String(sample[0].at)).getTime();
    const daysSpan = (newest - oldest) / day;
    if (daysSpan >= 1) postsPerWeek = Math.round((sample.length / (daysSpan / 7)) * 10) / 10;
  }

  // Save today's subscriber count for the trend. One row per channel per day.
  let subscriberTrend: {
    days: number; first: number; last: number; change: number;
    change_percent: number | null; since: string;
  } | null = null;
  if (subscribers !== null) {
    try {
      const today = new Date().toISOString().slice(0, 10);
      await admin.from('transfer_channel_subscriber_history').upsert(
        { chat_id: chatId, day: today, subscribers },
        { onConflict: 'chat_id,day' },
      );
    } catch { /* keep going without history */ }
  }
  try {
    const { data: hist } = await admin
      .from('transfer_channel_subscriber_history')
      .select('day, subscribers')
      .eq('chat_id', chatId)
      .order('day', { ascending: true });
    if (Array.isArray(hist) && hist.length >= 2) {
      const first = hist[0] as { day: string; subscribers: number };
      const last = hist[hist.length - 1] as { day: string; subscribers: number };
      const change = Number(last.subscribers) - Number(first.subscribers);
      const pct = Number(first.subscribers) > 0
        ? Math.round((change / Number(first.subscribers)) * 1000) / 10
        : null;
      subscriberTrend = {
        days: hist.length,
        first: Number(first.subscribers),
        last: Number(last.subscribers),
        change,
        change_percent: pct,
        since: String(first.day),
      };
    }
  } catch { /* no history yet */ }

  const payload = {
    title,
    is_public: isPublic,
    subscribers,
    average_views: avg7,
    views_change_7d: change7,
    views_change_percent_7d: changePct7,
    average_views_20: avg20,
    average_views_20_count: matureViews.length,
    views_percent: viewsPercent,
    posts_per_week: postsPerWeek,
    posts_last_7d: last7.filter((p) => p.views !== null).length,
    posts_prev_7d: prev7.filter((p) => p.views !== null).length,
    last_post_at: sample.length > 0 ? sample[sample.length - 1].at : null,
    // t.me does not publish a creation date. Do not invent one.
    created_at: null,
    recent_posts: sample.slice(-5).reverse().map((p) => ({
      text: p.text, at: p.at, views: p.views,
    })),
    chart_posts: sample.map((p) => ({ at: p.at, views: p.views })),
    sampled_posts: sample.length,
    updated_at: new Date().toISOString(),
    subscriber_trend: subscriberTrend,
    reason: isPublic ? null : 'This channel is private, so the public post numbers are not available.',
  };

  try {
    await admin.from('transfer_chat_stats').upsert({
      chat_id: chatId, asset_ref: t.asset_ref, payload, fetched_at: new Date().toISOString(),
    }, { onConflict: 'chat_id' });
  } catch { /* the card still shows live numbers */ }

  return payload;
}

async function collectChannelSubscribers(): Promise<Record<string, unknown>> {
  // Listed channels are the Telegram channels and groups that appear in a deal.
  const { data: rows } = await admin
    .from('transfer_offers')
    .select('asset_chat_id, asset_ref, method')
    .in('method', ['telegram_channel', 'telegram_group']);
  const seen = new Set<string>();
  const targets: Array<{ chatId: number | null; ref: string }> = [];
  for (const r of (rows as Array<{ asset_chat_id: number | null; asset_ref: string; method: string }>) ?? []) {
    const key = r.asset_chat_id ? `id:${r.asset_chat_id}` : `ref:${String(r.asset_ref ?? '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ chatId: r.asset_chat_id, ref: String(r.asset_ref ?? '') });
  }

  const today = new Date().toISOString().slice(0, 10);
  let saved = 0;
  const errors: string[] = [];
  for (const t of targets) {
    try {
      const target = t.chatId ? String(t.chatId) : telegramTarget(t.ref);
      if (!target) continue;
      const chat = await tgCall('getChat', { chat_id: target });
      if (!chat.ok) { errors.push(`getChat failed for ${target}`); continue; }
      const chatId = Number(chat.data.result.id);
      const count = await tgCall('getChatMemberCount', { chat_id: chatId });
      if (!count.ok) { errors.push(`count failed for ${chatId}`); continue; }
      const subscribers = Number(count.data.result);
      await admin.from('transfer_channel_subscriber_history').upsert(
        { chat_id: chatId, day: today, subscribers },
        { onConflict: 'chat_id,day' },
      );
      saved += 1;
    } catch (e) {
      errors.push(String(e));
    }
  }
  return { saved, total: targets.length, day: today, errors };
}

// -------------------------------------------------------- Telegram checks ---
async function verifyTelegramChannel(t: Transfer, stage: 'ownership' | 'transfer', detail: string[]): Promise<boolean> {
  if (!TG_BOT_TOKEN) { detail.push('The MelaSeek Telegram bot is not configured.'); return false; }
  const target = t.asset_chat_id ? String(t.asset_chat_id) : telegramTarget(t.asset_ref);
  if (!target) { detail.push('That is not a valid Telegram link or @username.'); return false; }

  const chat = await tgCall('getChat', { chat_id: target });
  if (!chat.ok) {
    detail.push(t.asset_chat_id
      ? 'That channel was deleted, or the MelaSeek bot was removed from it. Add @MelaSeek_verify_bot as an admin again.'
      : 'The MelaSeek bot cannot see that chat. Add the bot as an admin first.');
    return false;
  }
  const chatId = chat.data.result.id;
  const chatTitle = String(chat.data.result.title ?? chat.data.result.username ?? chatId);
  // Track the chat by id: a renamed channel keeps working.
  if (t.id) {
    await admin.from('transfer_offers')
      .update({ asset_chat_id: chatId, asset_chat_title: chatTitle })
      .eq('id', t.id).is('asset_chat_id', null);
  }
  const me = await tgCall('getMe', {});
  const botId = me.data?.result?.id;

  const admins = await tgCall('getChatAdministrators', { chat_id: chatId });
  if (!admins.ok) {
    detail.push('The bot is not an admin of that chat, so the member list cannot be checked.');
    return false;
  }

  const list = (admins.data.result ?? []) as Array<{ status: string; user: { id: number; username?: string } }>;
  const seller = await readIdentity(t.seller_user, 'telegram');
  const buyer = await readIdentity(t.buyer_user, 'telegram');
  // The id locked to the deal wins over a later identity link. It cannot be
  // changed by editing the profile or linking another Telegram account.
  const sellerId = t.seller_telegram_id ?? seller?.external_id ?? null;
  const buyerId = t.buyer_telegram_id ?? buyer?.external_id ?? null;

  const isCreator = (id?: string | number) =>
    !!id && list.some((a) => String(a.user.id) === String(id) && a.status === 'creator');

  if (stage === 'ownership') {
    if (!sellerId) { detail.push('The seller has not linked a Telegram account yet.'); return false; }
    if (!isCreator(sellerId)) {
      detail.push('The seller is not the creator of that Telegram chat. Ownership is not proven.');
      return false;
    }
    detail.push(`Seller @${seller?.display_name ?? sellerId} is the creator.`);
    return true;
  }

  if (!buyerId) {
    detail.push('The buyer has not verified a Telegram account for this deal yet.');
    return false;
  }
  if (sellerId && String(sellerId) === String(buyerId)) {
    detail.push('The buyer Telegram account is the same as the seller\'s. No transfer can be proven.');
    return false;
  }
  if (t.creator_at_payment && String(t.creator_at_payment) === String(buyerId)) {
    detail.push('The owner has not changed. The buyer account is the same as the seller.');
    return false;
  }
  if (botId && String(botId) === String(buyerId)) {
    detail.push('The buyer account cannot be the MelaSeek bot.');
    return false;
  }
  if (!isCreator(buyerId)) {
    detail.push('The locked buyer Telegram account is not the creator of the chat yet. Finish the transfer first.');
    return false;
  }
  // No seller-admin rule. The creator id is the whole proof of the transfer: as
  // the new owner the buyer can remove the seller whenever they want.

  // Keep the proof for good. This is what the payout rule reads.
  await admin.from('transfer_offers').update({
    buyer_creator_seen_at: new Date().toISOString(),
    verified_creator_id: Number(buyerId),
  }).eq('deal_id', t.deal_id).is('buyer_creator_seen_at', null);
  await admin.from('transfer_audit').insert({
    deal_id: t.deal_id, action: 'buyer_locked_id_seen_as_creator',
    detail: { buyer_telegram_id: buyerId, chat_id: chatId, at: new Date().toISOString() },
  });
  detail.push(`Buyer (Telegram id ${buyerId}) is now the creator. Transfer verified.`);
  return true;
}

async function verifyTelegramBotToken(t: Transfer, stage: 'ownership' | 'transfer', token: string, detail: string[]) {
  if (!token || token.length < 20) { detail.push('That does not look like a bot token.'); return false; }
  if (looksLikePassword(token)) { detail.push('Send the bot token only. Never send a password or 2FA code.'); return false; }

  const me = await tgCall('getMe', {}, token);
  if (!me.ok) {
    detail.push(stage === 'ownership'
      ? 'Telegram rejected that token.'
      : 'Telegram rejected the new token. Make sure it was revoked and re-issued in BotFather.');
    return false;
  }
  const bot = me.data.result as { id: number; username?: string };
  const expected = telegramTarget(t.asset_ref);
  if (expected && expected.startsWith('@') && bot.username &&
      expected.slice(1).toLowerCase() !== bot.username.toLowerCase()) {
    detail.push(`That token belongs to @${bot.username}, not to ${expected}.`);
    return false;
  }

  if (stage === 'ownership') {
    detail.push(`Token works: this is the bot @${bot.username ?? bot.id}.`);
    await admin.from('transfer_secrets').upsert(
      { deal_id: t.deal_id, kind: 'bot_token_seller', ciphertext: await encryptSecret(token) },
      { onConflict: 'deal_id' },
    );
    return true;
  }

  // Transfer stage: the old token must be dead, the new one must work.
  const { data: old } = await admin
    .from('transfer_secrets')
    .select('ciphertext')
    .eq('deal_id', t.deal_id)
    .maybeSingle();
  const oldToken = old?.ciphertext ? await decryptSecret(old.ciphertext as string) : null;
  if (oldToken) {
    const stillAlive = await tgCall('getMe', {}, oldToken);
    if (stillAlive.ok) {
      detail.push('The seller token still works. The buyer must revoke it in BotFather first.');
      return false;
    }
    detail.push('The seller token is revoked.');
  }
  detail.push(`New token works for @${bot.username ?? bot.id}.`);
  await admin.from('transfer_secrets').upsert(
    { deal_id: t.deal_id, kind: 'bot_token_buyer', ciphertext: await encryptSecret(token) },
    { onConflict: 'deal_id' },
  );
  return true;
}

// ----------------------------------------------------------- Discord check --
const ADMIN_PERMISSION = 8n;

async function verifyDiscord(t: Transfer, stage: 'ownership' | 'transfer', detail: string[]) {
  if (!DISCORD_BOT_TOKEN) { detail.push('The MelaSeek Discord bot is not configured.'); return false; }
  const guildId = discordGuildId(t.asset_ref);
  if (!guildId) { detail.push('That is not a Discord server id or invite.'); return false; }

  const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {
    headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
  });
  if (!res.ok) {
    detail.push('The MelaSeek bot is not in that server. Add it first.');
    return false;
  }
  const guild = await res.json() as { owner_id: string; name?: string; permissions?: string };

  const seller = await readIdentity(t.seller_user, 'discord');
  const buyer = await readIdentity(t.buyer_user, 'discord');

  if (stage === 'ownership') {
    if (!seller) { detail.push('The seller has not linked a Discord account yet.'); return false; }
    if (String(guild.owner_id) !== String(seller.external_id)) {
      detail.push('The seller is not the owner of that Discord server.');
      return false;
    }
    detail.push(`Seller owns the server "${guild.name ?? guildId}".`);
    return true;
  }

  if (!buyer) { detail.push('The buyer has not linked a Discord account yet.'); return false; }
  if (String(guild.owner_id) !== String(buyer.external_id)) {
    detail.push('The buyer is not the owner of the server yet.');
    return false;
  }
  if (seller) {
    const member = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${seller.external_id}`, {
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
    });
    if (member.ok) {
      const body = await member.json() as { roles?: string[] };
      const roles = await fetch(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
      });
      const all = roles.ok ? (await roles.json() as Array<{ id: string; permissions: string }>) : [];
      const admin = (body.roles ?? []).some((id) => {
        const role = all.find((r) => r.id === id);
        return role ? (BigInt(role.permissions) & ADMIN_PERMISSION) === ADMIN_PERMISSION : false;
      });
      if (admin) {
        detail.push('The seller is still an administrator. Remove the seller first.');
        return false;
      }
    }
    detail.push('The seller is not an administrator.');
  }
  detail.push('Buyer owns the server and the seller has no admin rights.');
  return true;
}

// ------------------------------------------------------------ GitHub check --
async function verifyGithub(t: Transfer, stage: 'ownership' | 'transfer', detail: string[]) {
  const repo = githubRepo(t.asset_ref);
  if (!repo) { detail.push('Use a repository link like github.com/owner/repo.'); return false; }

  const info = await gh(`/repos/${repo.owner}/${repo.repo}`);
  if (!info.ok) { detail.push('GitHub could not read that repository.'); return false; }
  const owner = String(info.data?.owner?.login ?? '');

  const seller = await readIdentity(t.seller_user, 'github');
  const buyer = await readIdentity(t.buyer_user, 'github');

  if (stage === 'ownership') {
    if (!seller) { detail.push('The seller has not signed in with GitHub yet.'); return false; }
    if (owner.toLowerCase() !== seller.external_id.toLowerCase()) {
      detail.push(`The repository belongs to ${owner}, not to ${seller.external_id}.`);
      return false;
    }
    detail.push(`Seller owns ${repo.owner}/${repo.repo}.`);
    return true;
  }

  if (!buyer) { detail.push('The buyer has not signed in with GitHub yet.'); return false; }
  if (owner.toLowerCase() !== buyer.external_id.toLowerCase()) {
    detail.push('The repository owner is not the buyer yet.');
    return false;
  }
  if (seller) {
    const collab = await gh(`/repos/${repo.owner}/${repo.repo}/collaborators/${seller.external_id}`);
    if (collab.ok) {
      detail.push('The seller still has access. Remove the seller as a collaborator first.');
      return false;
    }
  }
  detail.push('Buyer owns the repository and the seller has no access.');
  return true;
}

// ------------------------------------------------------------ Domain check --
async function dnsTxt(name: string): Promise<string[]> {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, {
      headers: { Accept: 'application/dns-json' },
    });
    const body = await res.json() as { Answer?: Array<{ data: string }> };
    return (body.Answer ?? []).map((a) => a.data.replace(/"/g, '').replace(/\s+/g, ' ').trim());
  } catch {
    return [];
  }
}

export const domainCode = (dealId: string) => `melaseek-transfer=${dealId.replace(/-/g, '').slice(0, 16)}`;

async function verifyDomain(t: Transfer, stage: 'ownership' | 'transfer', detail: string[]): Promise<boolean | 'manual'> {
  const domain = t.asset_ref.trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./i, '')
    .toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) { detail.push('That is not a domain name.'); return false; }

  if (stage === 'ownership') {
    // A registrar does not expose ownership over DNS, so a person checks it.
    detail.push('Domain ownership is checked by MelaSeek support at the registrar.');
    return 'manual';
  }

  const records = await dnsTxt(`_melaseek-challenge.${domain}`);
  const wanted = domainCode(t.deal_id);
  if (!records.some((r) => r.includes(wanted))) {
    detail.push(`Add a DNS TXT record: _melaseek-challenge.${domain} = ${wanted}`);
    return false;
  }
  detail.push('The buyer control code is in DNS. Support still confirms the registrar transfer.');
  return true;
}

// -------------------------------------------------------------- USDT check --
const USDT = {
  trc20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  bep20: '0x55d398326f99059ff775485246999027b3197955',
};

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Hex(value: string): string {
  let num = 0n;
  for (const ch of value) {
    const idx = B58.indexOf(ch);
    if (idx < 0) throw new Error('bad base58');
    num = num * 58n + BigInt(idx);
  }
  return num.toString(16).padStart(50, '0').slice(-40);
}

async function verifyUsdt(network: 'trc20' | 'bep20', txid: string, address: string, amount: number) {
  const detail: string[] = [];
  if (!/^[0-9a-f]{64}$/i.test(txid)) return fail('That is not a transaction id.');

  if (network === 'trc20') {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return fail('That is not a TRON address.');
    const info = await (await fetch('https://api.trongrid.io/wallet/gettransactioninfobyid', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: txid }),
    })).json() as { contractResult?: string[]; blockNumber?: number; receipt?: { result?: string } };
    if (!info || !info.blockNumber) return fail('That transaction is not confirmed on TRON yet.');

    const tx = await (await fetch('https://api.trongrid.io/wallet/gettransactionbyid', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: txid }),
    })).json() as { raw_data?: { contract?: Array<{ parameter?: { value?: { data?: string; contract_address?: string } } }> } };
    const call = tx?.raw_data?.contract?.[0]?.parameter?.value;
    if (!call?.data || String(call.contract_address).toLowerCase() !== base58Hex(USDT.trc20)) {
      return fail('That transaction is not a USDT (TRC20) transfer.');
    }
    const to = '41' + call.data.slice(8, 48);
    const toBase = address;
    const { data: latest } = await (await fetch('https://api.trongrid.io/wallet/getnowblock', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).json() as { block_header?: { raw_data?: { number?: number } } };
    const confirmations = (latest?.block_header?.raw_data?.number ?? 0) - info.blockNumber;
    if (confirmations < 19) return fail(`Only ${confirmations} confirmations. Wait for 19.`);
    if (info.receipt?.result && info.receipt.result !== 'SUCCESS') return fail('That transaction failed on chain.');
    // Address bytes in the call data must match the receiving address.
    const target = await (await fetch('https://api.trongrid.io/wallet/validateaddress', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: toBase }),
    })).json() as { result?: boolean; hex?: string };
    if (!target?.result || !target.hex) return fail('That is not a valid TRON address.');
    if (String(target.hex).toLowerCase() !== '41' + call.data.slice(8, 48).toLowerCase()) {
      return fail('The transfer went to a different address.');
    }
    const sent = Number(BigInt('0x' + call.data.slice(48, 112))) / 1e6;
    if (Math.abs(sent - amount) > 0.01) return fail(`The transaction amount is ${sent} USDT, not ${amount}.`);
    detail.push(`${sent} USDT to ${address} with ${confirmations} confirmations.`);
    return pass(detail.join(' '), { confirmations, amount: sent, to });
  }

  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return fail('That is not a BSC address.');
  const rpc = 'https://bsc-dataseed.binance.org';
  const call = async (method: string, params: unknown[]) => {
    const res = await fetch(rpc, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return (await res.json()).result;
  };
  const receipt = await call('eth_getTransactionReceipt', [txid]);
  if (!receipt) return fail('That transaction is not confirmed on BSC yet.');
  if (receipt.status !== '0x1') return fail('That transaction failed on chain.');

  const latestHex = await call('eth_blockNumber', []);
  const confirmations = parseInt(latestHex, 16) - parseInt(receipt.blockNumber, 16);
  if (confirmations < 15) return fail(`Only ${confirmations} confirmations. Wait for 15.`);

  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const log = (receipt.logs ?? []).find((l: { address: string; topics: string[] }) =>
    l.address?.toLowerCase() === USDT.bep20 && l.topics?.[0] === transferTopic);
  if (!log) return fail('That transaction is not a USDT (BEP20) transfer.');
  const to = '0x' + log.topics[2].slice(26);
  if (to.toLowerCase() !== address.toLowerCase()) return fail('The transfer went to a different address.');
  const sent = Number(BigInt(log.data)) / 1e18;
  if (Math.abs(sent - amount) > 0.01) return fail(`The transaction amount is ${sent} USDT, not ${amount}.`);
  detail.push(`${sent} USDT to ${address} with ${confirmations} confirmations.`);
  return pass(detail.join(' '), { confirmations, amount: sent, to });
}

// ---------------------------------------------------------------- handler ---
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  // ---- channel photo proxy ------------------------------------------------
  // The browser gets a clean URL with a deal id. The bot token stays here: the
  // download link is built and used on the server only.
  if (req.method === 'GET') {
    const url = new URL(req.url);
    if (url.searchParams.get('action') !== 'chat_photo') {
      return json({ error: 'Method not allowed' }, 405);
    }
    const dealId = String(url.searchParams.get('deal_id') ?? '');
    const { data: row } = await admin
      .from('transfer_offers')
      .select('asset_chat_id, asset_ref, method')
      .eq('deal_id', dealId)
      .maybeSingle();
    const target = row?.asset_chat_id ? String(row.asset_chat_id) : telegramTarget(String(row?.asset_ref ?? ''));
    if (!TG_BOT_TOKEN || !target) return json({ error: 'No photo' }, 404);
    const chat = await tgCall('getChat', { chat_id: target });
    const fileId = chat.data?.result?.photo?.big_file_id as string | undefined;
    if (!fileId) return json({ error: 'No photo' }, 404);
    const file = await tgCall('getFile', { file_id: fileId });
    const path = file.data?.result?.file_path as string | undefined;
    if (!path) return json({ error: 'No photo' }, 404);
    const img = await fetch(`https://api.telegram.org/file/bot${TG_BOT_TOKEN}/${path}`);
    if (!img.ok) return json({ error: 'No photo' }, 404);
    return new Response(img.body, {
      headers: {
        ...CORS,
        'Content-Type': img.headers.get('Content-Type') ?? 'image/jpeg',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  // The bot webhook registration and the watcher are server tasks. Accept both
  // the current secret key and a valid legacy service_role JWT (the gateway
  // already checks the signature when verify_jwt is on).
  const jwtRole = (() => {
    try {
      const part = authHeader.replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
      const raw = part.replace(/-/g, '+').replace(/_/g, '/');
      const padded = raw.padEnd(Math.ceil(raw.length / 4) * 4, '=');
      return JSON.parse(atob(padded))?.role ?? null;
    } catch {
      return null;
    }
  })();
  const serviceCall = !!SERVICE_KEY && (authHeader === `Bearer ${SERVICE_KEY}` || jwtRole === 'service_role');

  const body = await req.json().catch(() => ({}));
  const action = body.action ?? 'check';

  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData } = await asUser.auth.getUser();
  const user = userData?.user;
  if (!user && !((action === 'setup_webhook' || action === 'webhook_info' || action === 'collect_channel_subscribers' || action === 'chat_stats') && serviceCall)) {
    return json({ error: 'Please sign in' }, 401);
  }

  // ---- link an identity proven by OAuth (Discord, GitHub, Google) ----------
  if (action === 'link_identity') {
    const provider = String(body.provider ?? '');
    if (!['discord', 'github', 'google'].includes(provider)) {
      return json({ error: 'Unknown provider' }, 400);
    }
    const identity = (user.identities ?? []).find((i: { provider: string }) => i.provider === provider)
      ?? (user.app_metadata?.provider === provider ? { provider, id: user.id } : null);
    if (!identity) {
      return json({ error: `Sign in with ${provider} first, then link it.` }, 400);
    }
    const identityData = (identity as { identity_data?: Record<string, unknown> }).identity_data ?? {};
    const externalId = String(
      (identity as { id?: string }).id
      ?? identityData.sub
      ?? identityData.provider_id
      ?? '',
    );
    if (!externalId) return json({ error: 'That account returned no id' }, 400);
    const display = String(identityData.preferred_username ?? identityData.user_name ?? identityData.name ?? '');
    const res = await saveIdentity(user.id, provider, externalId, display || null);
    if (res?.error) return json({ error: res.error }, 400);
    return json({ success: true, provider, external_id: externalId, display_name: display || null });
  }

  // ---- profile-level Telegram link ---------------------------------------
  if (action === 'telegram_link_start') {
    const username = String(body.username ?? '').trim().replace(/^@/, '');
    const { data, error } = await admin.rpc('telegram_link_create_code', {
      p_user: user.id, p_username: username,
    });
    const res = (typeof data === 'string' ? JSON.parse(data) : data) as Record<string, unknown> | null;
    if (error || !res || res.error) {
      return json({ error: (res?.error as string) || error?.message || 'Could not start' }, 400);
    }
    const code = String(res.code ?? '');
    return json({
      success: true,
      id: res.id,
      code,
      claimed_username: res.claimed_username,
      expires_at: res.expires_at,
      deep_link: `https://t.me/${TG_BOT_USERNAME}?start=${code}`,
      bot_username: TG_BOT_USERNAME,
    });
  }

  if (action === 'telegram_link_status') {
    const id = String(body.id ?? '');
    const { data: row } = await admin
      .from('telegram_link_codes')
      .select('id,user_id,status,reason,expires_at,claimed_username,tg_username')
      .eq('id', id)
      .maybeSingle();
    if (!row || row.user_id !== user.id) return json({ error: 'Code not found' }, 404);
    // expire stale codes
    if (['pending', 'opened'].includes(String(row.status)) &&
        new Date(String(row.expires_at)).getTime() < Date.now()) {
      await admin.from('telegram_link_codes').update({ status: 'expired', reason: 'expired' }).eq('id', id);
      row.status = 'expired';
    }
    return json({
      id: row.id,
      status: row.status,
      reason: row.reason,
      expires_at: row.expires_at,
      claimed_username: row.claimed_username,
      tg_username: row.tg_username,
    });
  }

  if (action === 'telegram_unlink') {
    await admin.from('transfer_identity_links')
      .delete().eq('user_id', user.id).eq('provider', 'telegram');
    return json({ success: true });
  }

  // The photo is a URL to this same function with a deal id. No bot token and
  // no Telegram file link ever reaches the browser.
  // ---- channel card: name, open link, photo, membership -------------------
  // The photo is a URL to this same function with a deal id. No bot token and
  // no Telegram file link ever reaches the browser.
  if (action === 'chat_info') {
    const dealId = String(body.deal_id ?? '');
    const { data: deal } = await admin.from('deals').select('*').eq('id', dealId).maybeSingle();
    if (!deal) return json({ error: 'Deal not found' }, 404);
    if (deal.buyer_id !== user.id && deal.seller_id !== user.id) {
      return json({ error: 'This is not your deal' }, 403);
    }
    const { data: row } = await admin.from('transfer_offers').select('*').eq('deal_id', dealId).maybeSingle();
    if (!row) return json({ error: 'This is not a verified transfer' }, 400);
    const target = row.asset_chat_id ? String(row.asset_chat_id) : telegramTarget(String(row.asset_ref ?? ''));
    const facts = target ? await readChatAdmins(TG_BOT_TOKEN, target) : null;
    const link = facts?.username
      ? `https://t.me/${facts.username}`
      : facts?.chatId
        ? `https://t.me/c/${String(facts.chatId).replace(/^-100/, '')}`
        : String(row.asset_ref ?? '');
    const isBuyer = deal.buyer_id === user.id;
    const tgId = isBuyer ? row.buyer_telegram_id : row.seller_telegram_id;
    let joined = false;
    if (facts?.chatId && tgId) {
      const member = await tgCall('getChatMember', { chat_id: facts.chatId, user_id: Number(tgId) });
      const status = member.data?.result?.status as string | undefined;
      joined = ['creator', 'administrator', 'member'].includes(status ?? '')
        || (status === 'restricted' && member.data?.result?.is_member === true);
    }
    return json({
      title: facts?.title ?? row.asset_chat_title ?? row.asset_ref,
      link,
      photo_url: `${SUPABASE_URL}/functions/v1/transfer-verify?action=chat_photo&deal_id=${dealId}`,
      joined,
      buyer_locked: !!row.buyer_locked_at,
      buyer_telegram_id: row.buyer_telegram_id,
      buyer_tg_username: row.buyer_tg_username,
    });
  }

  // ---- start a Telegram bot verification code ------------------------------
  // The code is single use, lives 10 minutes, and is tied to this MelaSeek
  // user, the role (seller/buyer) and the offer. Only the bot can confirm it.
  // ---- daily subscriber count collection for listed channels ---------------
  if (action === 'collect_channel_subscribers') {
    if (!serviceCall) return json({ error: 'Service only' }, 403);
    return json(await collectChannelSubscribers());
  }

  // ---- statistics card: the buyer reads it before paying -------------------
  if (action === 'chat_stats') {
    const dealId = String(body.deal_id ?? '');
    if (!dealId) return json({ error: 'Missing deal' }, 400);
    const { data: deal } = await admin
      .from('deals').select('id,buyer_id,seller_id').eq('id', dealId).maybeSingle();
    if (!deal) return json({ error: 'Deal not found' }, 404);
    if (!serviceCall && deal.buyer_id !== user?.id && deal.seller_id !== user?.id) {
      return json({ error: 'This is not your deal' }, 403);
    }
    return json(await channelStats(dealId));
  }

  if (action === 'start_verify') {
    if (!TG_BOT_TOKEN) return json({ error: 'The Telegram bot is not configured' }, 503);
    const role = body.role === 'buyer' ? 'buyer' : body.role === 'seller' ? 'seller' : '';
    if (!role) return json({ error: 'Say who is verifying' }, 400);

    const dealId = String(body.deal_id ?? '');
    // The composer saves a draft first; its id arrives here so the code is
    // attached to the draft and can be found again after a reload.
    const draftId = String(body.draft_id ?? '');
    let assetType = String(body.asset_type ?? '').trim();
    let assetRef = String(body.asset_ref ?? '').trim();
    let transferRow: Transfer | null = null;

    if (dealId) {
      const { data: deal } = await admin.from('deals').select('*').eq('id', dealId).maybeSingle();
      if (!deal) return json({ error: 'Deal not found' }, 404);
      if (deal.buyer_id !== user.id && deal.seller_id !== user.id) {
        return json({ error: 'This is not your deal' }, 403);
      }
      const { data: t } = await admin.from('transfer_offers').select('*').eq('deal_id', dealId).maybeSingle();
      if (!t) return json({ error: 'This offer is not a verified transfer' }, 400);
      transferRow = t as Transfer;
      if (transferRow.method !== 'telegram_channel' && transferRow.method !== 'telegram_group') {
        return json({ error: 'This product type does not use the Telegram bot' }, 400);
      }
      if (deal.status === 'disputed') return json({ error: 'This deal is in dispute' }, 409);
      if (['released', 'refunded', 'cancelled', 'expired'].includes(String(deal.status))) {
        return json({ error: 'This offer is closed' }, 409);
      }
      if (role === 'seller' && transferRow.seller_user !== user.id) {
        return json({ error: 'Only the seller can verify ownership' }, 403);
      }
      if (role === 'buyer' && transferRow.buyer_user !== user.id) {
        return json({ error: 'Only the buyer can verify the buyer account' }, 403);
      }
      if (role === 'seller' && transferRow.ownership_verified_at) {
        return json({ error: 'Ownership is already verified for this offer.' }, 409);
      }
      // The seller never verifies ownership before accepting a buyer's offer.
      if (role === 'seller' && !transferRow.seller_accepted_at) {
        return json({ error: "The seller must accept the buyer's offer first." }, 409);
      }
      if (role === 'buyer' && transferRow.buyer_locked_at) {
        return json({ error: 'The buyer Telegram account is already locked to this deal and cannot be changed.' }, 409);
      }
      if (role === 'buyer' && deal.status !== 'pending') {
        return json({ error: 'The buyer account is locked before payment. This offer already moved on.' }, 409);
      }
      if (role === 'buyer' && transferRow && !transferRow.ownership_verified_at) {
        return json({ error: 'The seller has not accepted this offer yet.' }, 409);
      }
      assetType = transferRow.asset_type;
      assetRef = transferRow.asset_ref;
    } else {
      if (role !== 'seller') return json({ error: 'A buyer code needs an offer' }, 400);
      if (draftId) {
        const { data: draft } = await admin
          .from('transfer_offer_drafts').select('*').eq('id', draftId).maybeSingle();
        if (!draft) return json({ error: 'That draft is gone. Press Verify with Telegram again.' }, 404);
        if (draft.user_id !== user.id) return json({ error: 'That is not your draft' }, 403);
        assetType = String(draft.asset_type ?? '');
        assetRef = String(draft.asset_ref ?? '');
      }
      if (!['telegram_channel', 'telegram_group'].includes(assetType)) {
        return json({ error: 'Only Telegram channels and groups use a bot code' }, 400);
      }
      if (assetRef.length < 2) return json({ error: 'Add the channel link first' }, 400);
    }

    const target = transferRow?.asset_chat_id ? String(transferRow.asset_chat_id) : telegramTarget(assetRef);
    if (!target) return json({ error: 'That is not a valid Telegram link or @username.' }, 400);

    const facts = await readChatAdmins(TG_BOT_TOKEN, target);
    if (!facts.ok || !facts.chatId) return json({ error: facts.error ?? 'The bot cannot read that chat.' }, 400);

    const me = await tgCall('getMe', {});
    if (!(await botIsAdmin(TG_BOT_TOKEN, facts.chatId, me.data?.result?.id ?? null))) {
      return json({ error: 'Add @' + (TG_BOT_USERNAME || 'MelaSeek_verify_bot') + ' as an admin of the channel, then try again.' }, 400);
    }

    const { data: created, error: codeError } = await admin.rpc('transfer_create_verify_code', {
      p_user: user.id, p_deal: dealId || null, p_role: role,
      p_asset_type: assetType, p_asset_ref: assetRef,
    });
    // Keep the real fault in the log: "Could not make a code" alone hid a SQL
    // error for hours once.
    if (codeError) console.error(`transfer_create_verify_code failed: ${codeError.message}`);
    const c = created as { id?: string; code?: string; expires_at?: string; error?: string } | null;
    if (!c?.id || !c?.code) return json({ error: c?.error ?? codeError?.message ?? 'Could not make a code. Try again.' }, 400);

    await admin.rpc('transfer_attach_verify_chat', {
      p_id: c.id, p_chat: facts.chatId, p_title: facts.title,
    });

    // Keep the draft and its code together, so reopening the chat restores the
    // same panel: same code, same status, same fields.
    if (draftId) {
      await admin.rpc('transfer_draft_attach_code', { p_draft: draftId, p_code: c.id });
    }

    const bot = TG_BOT_USERNAME || 'MelaSeek_verify_bot';
    return json({
      id: c.id,
      draft_id: draftId || null,
      code: c.code,
      expires_at: c.expires_at,
      chat_title: facts.title,
      bot_username: bot,
      deep_link: `https://t.me/${bot}?start=${c.code}`,
      manual_command: `/start ${c.code}`,
    });
  }

  // ---- poll the caller's own code -----------------------------------------
  if (action === 'verify_status') {
    const id = String(body.id ?? '');
    if (!id) return json({ error: 'Missing code' }, 400);
    const { data, error } = await asUser.rpc('transfer_verify_status', { p_id: id });
    if (error) return json({ error: error.message }, 400);
    return json(data ?? { error: 'Code not found' });
  }

  // ---- verified release ----------------------------------------------------
  // Money only moves after a fresh, live look at the channel: the buyer must
  // be the creator and the seller must have no admin rights. If anything is
  // uncertain the transfer is held for MelaSeek support instead.
  if (action === 'release') {
    const dealId = String(body.deal_id ?? '');
    if (!dealId) return json({ error: 'Missing deal' }, 400);
    const { data: deal } = await admin.from('deals').select('*').eq('id', dealId).maybeSingle();
    if (!deal) return json({ error: 'Deal not found' }, 404);
    if (deal.buyer_id !== user.id && !(await isAdminUser(user.id))) {
      return json({ error: 'Only the buyer can release the funds' }, 403);
    }
    if (deal.status === 'disputed') return json({ error: 'This deal is in dispute. MelaSeek support decides.' }, 409);
    if (!['paid', 'delivered'].includes(String(deal.status))) {
      return json({ error: 'This deal cannot be released right now' }, 409);
    }
    const { data: tRow } = await admin.from('transfer_offers').select('*').eq('deal_id', dealId).maybeSingle();
    if (!tRow) return json({ error: 'This is not a verified transfer' }, 400);
    const t = tRow as Transfer;
    if (!['review_window', 'release_due', 'admin_approved'].includes(t.status)) {
      return json({ error: 'The transfer is not verified yet. The money stays in escrow.' }, 409);
    }
    if ((t.method === 'telegram_channel' || t.method === 'telegram_group') &&
        t.seller_telegram_id && t.buyer_telegram_id &&
        String(t.seller_telegram_id) === String(t.buyer_telegram_id)) {
      await admin.from('transfer_offers').update({ status: 'held', updated_at: new Date().toISOString() }).eq('deal_id', dealId);
      await admin.from('transfer_audit').insert({
        deal_id: dealId, actor_id: user.id, action: 'held_same_account',
        detail: { reason: 'buyer and seller Telegram accounts are the same' },
      });
      return json({ held: true, error: 'The buyer and seller Telegram accounts are the same. Support must review it.' }, 409);
    }
    if ((t.method === 'telegram_channel' || t.method === 'telegram_group') &&
        t.creator_at_payment && t.buyer_telegram_id &&
        String(t.creator_at_payment) === String(t.buyer_telegram_id)) {
      await admin.from('transfer_offers').update({ status: 'held', updated_at: new Date().toISOString() }).eq('deal_id', dealId);
      await admin.from('transfer_audit').insert({
        deal_id: dealId, actor_id: user.id, action: 'held_same_account',
        detail: { reason: 'no real ownership change' },
      });
      return json({ held: true, error: 'No real ownership change. Support must review it.' }, 409);
    }
    if ((t.method === 'telegram_channel' || t.method === 'telegram_group') && !t.buyer_telegram_id) {
      await admin.from('transfer_offers').update({ status: 'held', updated_at: new Date().toISOString() }).eq('deal_id', dealId);
      await admin.from('transfer_audit').insert({
        deal_id: dealId, actor_id: user.id, action: 'held_no_buyer_lock',
        detail: { reason: 'No buyer Telegram id is locked to this deal' },
      });
      return json({ error: 'No buyer Telegram account is locked to this deal. Support must review it. The money stays in escrow.' }, 409);
    }
    if (t.method === 'telegram_channel' || t.method === 'telegram_group') {
      const detail: string[] = [];
      const stillOk = await verifyTelegramChannel(t, 'transfer', detail);
      if (!stillOk) {
        // Uncertain: keep the money held for an admin, never release.
        await admin.rpc('transfer_record_check', {
          p_deal: dealId, p_stage: 'transfer', p_passed: false,
          p_detail: { reason: 'Release stopped: ' + detail.join(' '), stage: 'transfer', at: new Date().toISOString() },
          p_actor: user.id,
        });
        await admin.rpc('transfer_record_check', {
          p_deal: dealId, p_stage: 'bot_token', p_passed: false,
          p_detail: { reason: 'Release stopped', stage: 'release' }, p_actor: user.id,
        });
        await admin.from('transfer_offers').update({ status: 'held', updated_at: new Date().toISOString() }).eq('deal_id', dealId);
        await admin.from('transfer_audit').insert({
          deal_id: dealId, actor_id: user.id, action: 'held_for_admin',
          detail: { reason: 'release re-check failed', detail: detail.join(' ') },
        });
        return json({ held: true, error: 'The release check did not pass: ' + detail.join(' ') }, 409);
      }
    }
    const { data, error } = await admin.rpc('transfer_release_verified', {
      p_deal: dealId, p_actor: user.id,
      p_note: 'Released after a fresh ownership check',
    });
    if (error) return json({ error: error.message }, 400);
    const res = data as { success?: boolean; error?: string; message?: string; amount?: number } | null;
    if (res?.error) return json({ error: res.error }, 409);
    if (res?.success) {
      await admin.from('transfer_audit').insert({
        deal_id: dealId, actor_id: user.id, action: 'released_after_recheck',
        detail: { reason: 'live ownership check passed' },
      });
    }
    return json(res ?? { error: 'Release failed' });
  }

  // ---- admin: read the webhook state --------------------------------------
  if (action === 'webhook_info') {
    const allowed = serviceCall || (user ? await isAdminUser(user.id) : false);
    if (!allowed) return json({ error: 'Admins only' }, 403);
    if (!TG_BOT_TOKEN) return json({ error: 'The Telegram bot is not configured' }, 503);
    const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/getWebhookInfo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const out = await res.json().catch(() => null);
    return json({ ok: out?.ok === true, info: out?.result ?? null });
  }

  // ---- admin: register the bot webhook ------------------------------------
  if (action === 'setup_webhook') {
    const allowed = serviceCall || (user ? await isAdminUser(user.id) : false);
    if (!allowed) return json({ error: 'Admins only' }, 403);
    if (!TG_BOT_TOKEN) return json({ error: 'The Telegram bot is not configured' }, 503);
    const secret = await webhookSecret(TG_BOT_TOKEN);
    const url = `${SUPABASE_URL}/functions/v1/telegram-bot`;
    const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query', 'chat_member', 'my_chat_member'],
      }),
    });
    const out = await res.json().catch(() => null);
    return json({ ok: out?.ok === true, description: out?.description ?? null, url });
  }

  // ---- USDT on-chain check (feature flagged OFF) ---------------------------
  if (action === 'usdt') {
    const { data: flag } = await admin
      .from('feature_flags').select('enabled').eq('key', 'usdt_escrow_enabled').maybeSingle();
    if (!flag?.enabled) {
      return json({ error: 'USDT payments are not available yet. The National Bank of Ethiopia has not authorised them.' }, 403);
    }
    const network = body.network === 'bep20' ? 'bep20' : 'trc20';
    const result = await verifyUsdt(network, String(body.txid ?? ''), String(body.address ?? ''), Number(body.amount ?? 0));
    if (result.passed) {
      const { error } = await admin.from('usdt_payments').insert({
        deal_id: body.deal_id, network, to_address: String(body.address),
        amount_usdt: Number(body.amount), txid: String(body.txid).toLowerCase(),
        confirmations: (result as { confirmations?: number }).confirmations,
        status: 'verified', checked_at: new Date().toISOString(), check_detail: result,
      });
      if (error) return json({ error: 'That transaction id was already used.' }, 409);
    }
    return json(result);
  }

  // ---- ownership check before the offer is sent ---------------------------
  // The seller proves the account in the composer, so "Send offer" can stay
  // disabled until the server confirms it. No money is involved here.
  if (action === 'precheck') {
    const assetType = String(body.asset_type ?? '').trim();
    const assetRef = String(body.asset_ref ?? '').trim();
    if (assetRef.length < 2) return json({ passed: false, reason: 'Add the link or username first.' });
    if (assetRef.length > 300) return json({ passed: false, reason: 'That link is too long.' });

    const { data: rules } = await admin.rpc('transfer_asset_rules', { p_asset: assetType });
    if (!rules) return json({ error: 'Choose the product type first' }, 400);

    const method = String((rules as { method: string }).method);
    const pre = {
      id: '',
      deal_id: '',
      seller_user: user.id,
      buyer_user: user.id,
      asset_type: assetType,
      asset_ref: assetRef,
      method,
      risk: String((rules as { risk: string }).risk),
      status: 'ownership_pending',
      ownership_verified_at: null,
      transfer_verified_at: null,
    } as Transfer;

    const detail: string[] = [];
    let outcome = fail('Nothing checked');
    let ciphertext: string | null = null;
    // Step 2 of the composer shows two separate ticks: the bot is an admin,
    // and the sender owns the chat. The second needs the first, but a person
    // likes to see which part is already done.
    let botAdmin: boolean | null = null;

    try {
      switch (method) {
        case 'telegram_channel':
        case 'telegram_group': {
          botAdmin = await telegramBotIsAdmin(assetRef);
          const ok = await verifyTelegramChannel(pre, 'ownership', detail);
          outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
          break;
        }
        case 'telegram_bot': {
          const token = String(body.bot_token ?? '').trim();
          if (!token) {
            return json({
              needs_token: true,
              passed: false,
              reason: 'Paste the bot token from BotFather so MelaSeek can check the bot.',
            });
          }
          if (looksLikePassword(token)) {
            outcome = fail('Send the bot token only. Never send a password or 2FA code.');
            break;
          }
          const me = await tgCall('getMe', {}, token);
          if (!me.ok) { outcome = fail('Telegram rejected that token.'); break; }
          const bot = me.data.result as { id: number; username?: string };
          const expected = telegramTarget(assetRef);
          if (expected?.startsWith('@') && bot.username &&
              expected.slice(1).toLowerCase() !== bot.username.toLowerCase()) {
            outcome = fail(`That token belongs to @${bot.username}, not to ${expected}.`);
            break;
          }
          detail.push(`Token works: this is the bot @${bot.username ?? bot.id}.`);
          ciphertext = await encryptSecret(token);
          outcome = pass(detail.join(' '));
          break;
        }
        case 'discord': {
          const ok = await verifyDiscord(pre, 'ownership', detail);
          outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
          break;
        }
        case 'github': {
          const ok = await verifyGithub(pre, 'ownership', detail);
          outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
          break;
        }
        case 'domain': {
          outcome = manual('Domain ownership is checked by MelaSeek support at the registrar.');
          break;
        }
        case 'youtube':
          outcome = manual('YouTube is confirmed by MelaSeek support: sign in with Google and support checks the channel.');
          break;
        default:
          outcome = manual('MelaSeek support reviews this account by hand.');
      }
    } catch (err) {
      console.error('[transfer-verify] precheck failed', err);
      outcome = fail('The check could not finish. Try again in a moment.');
    }

    // A manual result never counts as a pass.
    if (!outcome.manual) {
      const { error } = await admin.from('transfer_prechecks').insert({
        user_id: user.id,
        asset_type: assetType,
        asset_ref: refNorm(assetRef),
        method,
        passed: outcome.passed,
        reason: outcome.reason,
        ciphertext,
      });
      if (error) console.error('[transfer-verify] precheck save failed', error.message);
    }

    return json({
      passed: outcome.passed, manual: outcome.manual, reason: outcome.reason, method,
      bot_admin: botAdmin,
    });
  }

  // ---- ownership / transfer check -----------------------------------------
  const dealId = String(body.deal_id ?? '');
  if (!dealId) return json({ error: 'Missing deal' }, 400);

  const { data: deal } = await admin.from('deals').select('*').eq('id', dealId).maybeSingle();
  if (!deal) return json({ error: 'Deal not found' }, 404);
  if (deal.buyer_id !== user.id && deal.seller_id !== user.id) {
    return json({ error: 'This is not your deal' }, 403);
  }
  const { data: transfer } = await admin
    .from('transfer_offers').select('*').eq('deal_id', dealId).maybeSingle();
  if (!transfer) return json({ error: 'This offer is not a verified transfer' }, 400);

  const t = transfer as Transfer;
  if (deal.status === 'disputed') return json({ error: 'This deal is in dispute' }, 409);

  const stage: 'ownership' | 'transfer' =
    t.ownership_verified_at && deal.status !== 'pending' ? 'transfer' : 'ownership';

  const detail: string[] = [];
  let outcome: { passed: boolean; manual: boolean; reason: string; extra?: Record<string, unknown> } = fail('Nothing checked');

  try {
    switch (t.method) {
      case 'telegram_channel':
      case 'telegram_group': {
        const ok = await verifyTelegramChannel(t, stage, detail);
        outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
        break;
      }
      case 'telegram_bot': {
        if (!body.bot_token) {
          return json({
            needs_token: true,
            passed: false,
            reason: stage === 'ownership'
              ? 'Paste the bot token from BotFather so MelaSeek can check the bot.'
              : 'Paste the NEW bot token after you revoke the old one.',
          });
        }
        if (user.id !== (stage === 'ownership' ? t.seller_user : t.buyer_user)) {
          return json({ error: stage === 'ownership' ? 'Only the seller can submit the bot token.' : 'Only the buyer can submit the new token.' }, 403);
        }
        const ok = await verifyTelegramBotToken(t, stage, String(body.bot_token), detail);
        outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
        break;
      }
      case 'discord': {
        const ok = await verifyDiscord(t, stage, detail);
        outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
        break;
      }
      case 'github': {
        const ok = await verifyGithub(t, stage, detail);
        outcome = ok ? pass(detail.join(' ')) : fail(detail.join(' '));
        break;
      }
      case 'domain': {
        const res = await verifyDomain(t, stage, detail);
        if (res === 'manual') outcome = manual(detail.join(' '));
        else outcome = res ? pass(detail.join(' ')) : fail(detail.join(' '));
        break;
      }
      case 'youtube':
        outcome = manual('YouTube is confirmed by MelaSeek support: sign in with Google, then support checks the channel and the removed seller.');
        break;
      default:
        outcome = manual('This account is reviewed by MelaSeek support. Put a code from the chat in the account profile or bio.');
    }
  } catch (err) {
    console.error('[transfer-verify] check failed', err);
    outcome = fail('The check could not finish. Try again in a moment.');
  }

  // A manual result never moves money and never marks a stage passed.
  if (!outcome.manual) {
    const { error } = await admin.rpc('transfer_record_check', {
      p_deal: dealId,
      p_stage: stage,
      p_passed: outcome.passed,
      p_detail: { reason: outcome.reason, at: new Date().toISOString(), stage },
      p_actor: user.id,
    });
    if (error) console.error('[transfer-verify] record failed', error.message);
  } else {
    await admin.rpc('transfer_record_check', {
      p_deal: dealId,
      p_stage: 'bot_token',
      p_passed: false,
      p_detail: { reason: outcome.reason, manual: true, at: new Date().toISOString(), stage },
      p_actor: user.id,
    });
  }

  return json({
    passed: outcome.passed,
    manual: outcome.manual,
    stage,
    reason: outcome.reason,
    risk: t.risk,
  });
});
