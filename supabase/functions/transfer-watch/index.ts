// Backup watcher for active paid Telegram transfers.
//
// Called every 15 seconds by pg_cron. It checks at most 8 deals per run, one at
// a time with a short pause, so it stays well below Telegram's rate limits.
//
// It never pays and never refunds. It only:
//   * records the live creator and chat title,
//   * records a locked buyer who is now the creator (starts the review window),
//   * freezes the transfer for an admin when the bot lost access.
//
// Deploy with verify_jwt on. Only the service role key may call it.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const TG_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const BOT_USERNAME = Deno.env.get('TELEGRAM_BOT_USERNAME') ?? 'MelaSeek_verify_bot';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const TG_URL = (method: string) => `https://api.telegram.org/bot${TG_BOT_TOKEN}/${method}`;

async function tg(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: any }> {
  if (!TG_BOT_TOKEN) return { ok: false, data: null };
  try {
    const res = await fetch(TG_URL(method), {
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

function telegramTarget(ref: string): string | null {
  const raw = (ref ?? '').trim();
  if (!raw) return null;
  if (/^-?\d{5,}$/.test(raw)) return raw;
  const link = raw.match(/t\.me\/(?:joinchat\/)?([A-Za-z0-9_+-]{3,})/i);
  const name = link ? link[1] : raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return null;
  return `@${name}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Due = {
  deal_id: string;
  asset_chat_id: number | null;
  asset_ref: string;
  method: string;
  asset_chat_title: string | null;
  buyer_telegram_id: number | null;
  seller_telegram_id: number | null;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 204 });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  // Accept the current secret key and a valid legacy service_role JWT. The
  // gateway already verified the JWT signature (verify_jwt is on).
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
  if (!TG_BOT_TOKEN) return json({ error: 'Telegram bot is not configured' }, 503);

  const { data, error } = await admin.rpc('transfer_watch_tick', { p_limit: 8 });
  if (error) {
    console.error(`transfer_watch_tick failed: ${error.message}`);
    return json({ error: 'watch query failed', detail: error.message }, 500);
  }
  const due = (Array.isArray(data) ? data : []) as Due[];

  let checked = 0;
  let frozen = 0;
  let buyerSeen = 0;

  const me = await tg('getMe', {});
  const botId = me.data?.result?.id as number | undefined;

  for (const row of due) {
    const target = row.asset_chat_id ? String(row.asset_chat_id) : telegramTarget(row.asset_ref);
    if (!target) {
      await admin.rpc('transfer_watch_apply', {
        p_deal: row.deal_id, p_chat_id: row.asset_chat_id, p_chat_title: row.asset_chat_title,
        p_creator_id: null, p_bot_ok: false,
      });
      frozen += 1;
      continue;
    }

    const chat = await tg('getChat', { chat_id: target });
    if (!chat.ok) {
      const out = await admin.rpc('transfer_watch_apply', {
        p_deal: row.deal_id, p_chat_id: row.asset_chat_id, p_chat_title: row.asset_chat_title,
        p_creator_id: null, p_bot_ok: false,
      });
      if ((out.data as { status?: string } | null)?.status === 'held') frozen += 1;
      await sleep(300);
      continue;
    }

    const chatId = chat.data.result.id as number;
    const chatTitle = String(chat.data.result.title ?? chat.data.result.username ?? chatId);
    const admins = await tg('getChatAdministrators', { chat_id: chatId });
    const member = botId ? await tg('getChatMember', { chat_id: chatId, user_id: botId }) : { ok: false, data: null };
    const botStatus = member.data?.result?.status as string | undefined;
    const botOk = admins.ok && (botStatus === 'administrator' || botStatus === 'creator');
    const list = (admins.data?.result ?? []) as Array<{
      status: string; user: { id: number; username?: string; first_name?: string };
    }>;
    const creator = list.find((a) => a.status === 'creator')?.user;

    const out = await admin.rpc('transfer_watch_apply', {
      p_deal: row.deal_id,
      p_chat_id: chatId,
      p_chat_title: chatTitle,
      p_creator_id: creator?.id ?? null,
      p_bot_ok: botOk,
      p_creator_username: creator?.username ?? null,
      p_creator_name: creator?.first_name ?? null,
    });
    const res = out.data as { status?: string; buyer_is_creator?: boolean } | null;
    if (res?.status === 'held') frozen += 1;
    if (res?.buyer_is_creator && row.buyer_telegram_id === creator?.id) buyerSeen += 1;
    checked += 1;

    // One deal every 300 ms: at most ~27 Telegram calls per run, far below the
    // Bot API's 30 requests per second.
    await sleep(300);
  }

  // One Telegram message to the seller: the buyer paid and joined. It is sent
  // once, after the money is in escrow, and never again.
  const { data: noticeRows } = await admin.rpc('transfer_paid_notice_take', { p_limit: 8 });
  const notices = (Array.isArray(noticeRows) ? noticeRows : []) as Array<{
    deal_id: string; asset_ref: string; asset_chat_title: string | null;
    seller_telegram_id: number | null; buyer_telegram_id: number; buyer_tg_username: string | null;
  }>;
  let noticed = 0;
  for (const n of notices) {
    if (!n.seller_telegram_id) {
      await admin.rpc('transfer_paid_notice_done', { p_deal: n.deal_id });
      continue;
    }
    const title = String(n.asset_chat_title ?? n.asset_ref).replace(/[<>&]/g, '');
    const who = n.buyer_tg_username ? `@${n.buyer_tg_username}` : `Telegram id ${n.buyer_telegram_id}`;
    const sent = await tg('sendMessage', {
      chat_id: n.seller_telegram_id,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      text: [
        '<b>Buyer accepted, paid and joined</b>', '',
        `Channel: <b>${title}</b>`,
        `Transfer ownership to: <b>${who}</b>`,
        `Telegram id: <code>${n.buyer_telegram_id}</code>`,
        '',
        'Transfer within 24 hours. Keep @MelaSeek_verify_bot as an admin.',
        'MelaSeek checks the owner change by itself. Do not press anything.',
      ].join('\n'),
    });
    if (sent.ok) {
      await admin.rpc('transfer_paid_notice_done', { p_deal: n.deal_id });
      noticed += 1;
    }
    await sleep(300);
  }

  return json({
    ok: true,
    bot: BOT_USERNAME,
    due: due.length,
    checked,
    frozen,
    buyer_seen_as_creator: buyerSeen,
    seller_notices: noticed,
  });
});
