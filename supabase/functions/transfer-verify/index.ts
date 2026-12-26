// Verified Transfer checks. Every decision here is server side: the browser can
// ask for a check, but it cannot claim the result. Results are written with the
// service role through public.transfer_record_check().
//
// Actions
//   { deal_id }                        -> run the check for the current stage
//   { deal_id, bot_token }             -> Telegram-bot token path only
//   { action: 'link_identity', provider, external_id, display_name }
//   { action: 'telegram_login', payload }   -> Telegram Login Widget proof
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

async function tgCall(method: string, body: Record<string, unknown>, token = TG_BOT_TOKEN) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok && data?.ok === true, data };
}

/** t.me link, @name, numeric id -> a chat id the Bot API accepts. */
function telegramTarget(ref: string): string | null {
  const raw = ref.trim();
  if (!raw) return null;
  if (/^-?\d{5,}$/.test(raw)) return raw;
  const link = raw.match(/t\.me\/(?:joinchat\/)?([A-Za-z0-9_+-]{3,})/i);
  const name = link ? link[1] : raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return null;
  return `@${name}`;
}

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

// -------------------------------------------------------- Telegram checks ---
async function verifyTelegramChannel(t: Transfer, stage: 'ownership' | 'transfer', detail: string[]): Promise<boolean> {
  if (!TG_BOT_TOKEN) { detail.push('The MelaSeek Telegram bot is not configured.'); return false; }
  const target = telegramTarget(t.asset_ref);
  if (!target) { detail.push('That is not a valid Telegram link or @username.'); return false; }

  const chat = await tgCall('getChat', { chat_id: target });
  if (!chat.ok) {
    detail.push('The MelaSeek bot cannot see that chat. Add the bot as an admin first.');
    return false;
  }
  const chatId = chat.data.result.id;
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

  const isAdmin = (id?: string | number) =>
    !!id && list.some((a) => String(a.user.id) === String(id) && (a.status === 'creator' || a.status === 'administrator'));
  const isCreator = (id?: string | number) =>
    !!id && list.some((a) => String(a.user.id) === String(id) && a.status === 'creator');

  if (stage === 'ownership') {
    if (!seller) { detail.push('The seller has not linked a Telegram account yet.'); return false; }
    if (!isCreator(seller.external_id)) {
      detail.push('The seller is not the creator of that Telegram chat. Ownership is not proven.');
      return false;
    }
    detail.push(`Seller @${seller.display_name ?? seller.external_id} is the creator.`);
    return true;
  }

  if (!buyer) { detail.push('The buyer has not linked a Telegram account yet.'); return false; }
  if (botId && String(botId) === String(buyer.external_id)) {
    detail.push('The buyer account cannot be the MelaSeek bot.');
    return false;
  }
  if (!isCreator(buyer.external_id)) {
    detail.push('The buyer is not the creator of the chat yet. Finish the transfer first.');
    return false;
  }
  if (seller && isAdmin(seller.external_id)) {
    detail.push('The seller is still an administrator of the chat. Remove the seller first.');
    return false;
  }
  detail.push(`Buyer is now the creator, and the seller has no admin rights.`);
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
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData } = await asUser.auth.getUser();
  const user = userData?.user;
  if (!user) return json({ error: 'Please sign in' }, 401);

  const body = await req.json().catch(() => ({}));
  const action = body.action ?? 'check';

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

  // ---- Telegram Login Widget proof ----------------------------------------
  if (action === 'telegram_login') {
    if (!TG_BOT_TOKEN) return json({ error: 'The Telegram bot is not configured' }, 503);
    const payload = body.payload as Record<string, string> | undefined;
    if (!payload?.hash || !payload?.id || !payload?.auth_date) {
      return json({ error: 'Telegram sent an incomplete answer' }, 400);
    }
    if (Date.now() / 1000 - Number(payload.auth_date) > 300) {
      return json({ error: 'That Telegram sign-in is too old. Try again.' }, 400);
    }
    const checkString = Object.keys(payload)
      .filter((k) => k !== 'hash')
      .sort()
      .map((k) => `${k}=${payload[k]}`)
      .join('\n');
    const secret = await crypto.subtle.digest('SHA-256', enc.encode(TG_BOT_TOKEN));
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(checkString)));
    const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== payload.hash) return json({ error: 'The Telegram answer could not be verified' }, 400);

    const res = await saveIdentity(user.id, 'telegram', payload.id, payload.username ?? null);
    if (res?.error) return json({ error: res.error }, 400);
    return json({ success: true, provider: 'telegram', external_id: payload.id, display_name: payload.username ?? null });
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

    try {
      switch (method) {
        case 'telegram_channel':
        case 'telegram_group': {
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

    return json({ passed: outcome.passed, manual: outcome.manual, reason: outcome.reason, method });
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
