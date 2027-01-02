// Telegram bot webhook for MelaSeek ownership proof.
//
// Flow
//   /start CODE      -> show the MelaSeek account, the channel, the warning and
//                       a Confirm button. Nothing is verified yet.
//   Confirm (button) -> compare the sender's numeric Telegram id with the
//                       channel creator's id. Equal = verified. The decision is
//                       written by public.transfer_verify_finish() only, which
//                       also enforces single use, the 10 minute life and the
//                       "one code, one Telegram account" rule.
//
// Deploy:  supabase functions deploy telegram-bot --no-verify-jwt
// Webhook: transfer-verify { action: 'setup_webhook' } (admin only) registers it.
// Secrets: TELEGRAM_BOT_TOKEN.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
// Shared Telegram helpers for transfer-verify and the bot webhook.
// The bot token stays on the server. Nothing here is reachable from a browser.

const TG_BOT = (token: string, method: string) =>
  `https://api.telegram.org/bot${token}/${method}`;

async function tgCall(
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
  const info = await tgCall(token, 'getChat', { chat_id: chat });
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

  const admins = await tgCall(token, 'getChatAdministrators', { chat_id: result.id });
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
  const member = await tgCall(token, 'getChatMember', {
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
  await tgCall(token, 'sendMessage', {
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
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  await tgCall(token, 'editMessageText', {
    chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function answerCallback(
  token: string,
  id: string,
  text: string,
  alert = false,
): Promise<void> {
  await tgCall(token, 'answerCallbackQuery', {
    callback_query_id: id, text: text.slice(0, 190), show_alert: alert,
  });
}

const html = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const TG_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TG_BOT_USERNAME = Deno.env.get('TELEGRAM_BOT_USERNAME') ?? 'MelaSeek_verify_bot';
// The button that takes a person back to MelaSeek after a successful check.
const MELASEEK_URL = Deno.env.get('MELASEEK_SITE_URL') ?? 'https://melaseek.com/deals';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// A plain /start gets a welcome, never an "invalid code" answer.
const WELCOME = [
  '👋 <b>Welcome to MelaSeek.</b>',
  '',
  'This bot proves that you own a Telegram channel or group. It also proves',
  'the buyer took control of it after the transfer.',
  '',
  '<b>How it works</b>',
  '1. Open MelaSeek and press “Verify with Telegram”.',
  '2. Telegram opens here with your code. If it does not, send the code as',
  '   <code>/start CODE</code>.',
  '3. Check the account and the channel, then press ✅ Confirm.',
  '',
  'An ownership code works for 10 minutes and only one time. A buyer join code',
  'stays open while the deal is open. MelaSeek never asks for a password, a',
  'login code or a token.',
].join('\n');

type TgUser = { id: number; username?: string; first_name?: string; is_bot?: boolean; status?: string };
type TgChat = { id: number; title?: string; username?: string; type?: string };
type Member = { user: TgUser; status: string; is_member?: boolean };
type Update = {
  message?: { message_id: number; text?: string; chat: TgChat; from?: TgUser };
  callback_query?: { id: string; data?: string; message?: { message_id: number; chat: TgChat }; from?: TgUser };
  chat_member?: { chat: TgChat; from?: TgUser; date?: number; old_chat_member?: Member; new_chat_member?: Member };
  my_chat_member?: { chat: TgChat; from?: TgUser; date?: number; old_chat_member?: Member; new_chat_member?: Member };
};

const displayName = (u?: TgUser | null) =>
  [u?.first_name, (u as { last_name?: string } | null)?.last_name].filter(Boolean).join(' ') ||
  u?.username || null;

/** The channel link the buyer opens before the check. */
function joinLink(facts: ChatFacts): string {
  return facts.username
    ? `https://t.me/${facts.username}`
    : `https://t.me/c/${String(facts.chatId).replace(/^-100/, '')}`;
}

/** Join channel plus "I joined": the two buttons stay on screen on a retry. */
function joinKeyboard(link: string, code: string) {
  return {
    inline_keyboard: [
      [{ text: 'Join channel', url: link }],
      [{ text: '✅ I joined', callback_data: `joined:${code}` }],
    ],
  };
}

/** The join prompt. A failed check keeps the same two buttons. */
function joinText(title: string, notJoined = false) {
  return notJoined
    ? [
      '<b>You haven\'t joined yet.</b>', '',
      'Join the channel, then check again.', '',
      `Channel: <b>${html(title)}</b>`,
      'The seller must transfer the channel to this exact account.',
    ].join('\n')
    : [
      '<b>Join the channel first</b>', '',
      `Channel: <b>${html(title)}</b>`, '',
      'Press Join. Then press “I joined”.',
      'MelaSeek locks this Telegram account by itself.',
      'The seller must transfer the channel to this exact account.',
    ].join('\n');
}

/** "Joined ✓" with one button that takes the person back to MelaSeek. */
const JOINED_KEYBOARD = {
  inline_keyboard: [[{ text: 'Go back to MelaSeek', url: MELASEEK_URL }]],
};

/** Store every owner, admin and bot change. The SQL function also freezes a
 *  paid transfer when the bot lost access. */
async function applyChatEvent(
  event: string,
  chat: TgChat,
  actor: TgUser | undefined,
  subject: TgUser | undefined,
  oldStatus: string | null,
  newStatus: string | null,
  raw: unknown,
) {
  const { error } = await admin.rpc('transfer_apply_chat_event', {
    p_event: event,
    p_chat_id: chat.id,
    p_chat_title: chat.title ?? chat.username ?? String(chat.id),
    p_actor_tg_id: actor?.id ?? null,
    p_actor_username: actor?.username ?? null,
    p_actor_name: displayName(actor),
    p_subject_tg_id: subject?.id ?? null,
    p_subject_username: subject?.username ?? null,
    p_subject_name: displayName(subject),
    p_old_status: oldStatus,
    p_new_status: newStatus,
    p_raw: raw ?? {},
  });
  if (error) console.error(`transfer_apply_chat_event(${event}, ${chat.id}) failed: ${error.message}`);
}

/** The newest paid deal for this chat whose locked buyer is the creator. */
async function verifiedDeal(chatId: number, creatorId: number) {
  const { data } = await admin.from('transfer_offers')
    .select('deal_id,asset_ref,asset_chat_title,buyer_telegram_id,seller_telegram_id,buyer_creator_seen_at,status')
    .eq('asset_chat_id', chatId)
    .eq('buyer_telegram_id', creatorId)
    .not('buyer_creator_seen_at', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as {
    deal_id: string; asset_ref: string; asset_chat_title: string | null;
    buyer_telegram_id: number; seller_telegram_id: number | null;
  } | null;
}

/** Tell both sides, in Telegram, that the owner change was recorded. */
async function notifyTransferVerified(chatId: number, creatorId: number) {
  const notice = await verifiedDeal(chatId, creatorId);
  if (!notice) return;
  const title = notice.asset_chat_title ?? notice.asset_ref;
  await sendMessage(TG_BOT_TOKEN, notice.buyer_telegram_id, [
    '<b>Transfer verified ✅</b>', '',
    `You are now the owner of <b>${html(title)}</b>.`,
    'The money is still in escrow. The deal is complete only after MelaSeek',
    'releases the money to the seller.',
    'Open MelaSeek to see the deadline.',
  ].join('\n'));
  if (notice.seller_telegram_id) {
    await sendMessage(TG_BOT_TOKEN, notice.seller_telegram_id, [
      '<b>Transfer verified by MelaSeek ✅</b>', '',
      `The buyer is now the owner of <b>${html(title)}</b>.`,
      'The money stays in escrow until MelaSeek releases it to you.',
    ].join('\n'));
  }
}

/** Send a buyer's one-use code to the lock step. Used when the buyer joins. */
async function finishCode(
  code: string,
  from: TgUser,
  facts: ChatFacts,
  isMember: boolean,
) {
  const { data, error } = await admin.rpc('transfer_verify_finish', {
    p_code: code,
    p_tg_id: from.id,
    p_tg_username: from.username ?? null,
    p_creator_id: facts.creatorId,
    p_seller_admin: false,
    p_chat_id: facts.chatId,
    p_chat_title: facts.title,
    p_is_member: isMember,
    p_tg_name: displayName(from),
  });
  if (error) {
    console.error(`transfer_verify_finish(${code}) failed: ${error.message}`);
    return null;
  }
  return data as {
    ok?: boolean; error?: string; message?: string; locked?: boolean;
    seller_telegram_id?: string | null;
  } | null;
}

/** A buyer who joins the channel is locked by itself: no tap needed. */
async function autoLockBuyer(chatId: number, user: TgUser | undefined) {
  if (!user || user.is_bot) return;
  const { data } = await admin.from('transfer_verify_codes')
    .select('code')
    .eq('chat_id', chatId)
    .eq('tg_user_id', user.id)
    .eq('role', 'buyer')
    .in('status', ['pending', 'opened'])
    .gt('expires_at', new Date().toISOString())
    .limit(1)
    .maybeSingle();
  if (!data) return;
  const facts = await readChatAdmins(TG_BOT_TOKEN, chatId);
  if (!facts.ok) return;
  const member = await tgCall(TG_BOT_TOKEN, 'getChatMember', {
    chat_id: chatId, user_id: user.id,
  });
  const status = member.data?.result?.status as string | undefined;
  const joined = ['creator', 'administrator', 'member'].includes(status ?? '')
    || (status === 'restricted' && member.data?.result?.is_member === true);
  if (!joined) return;
  const done = await finishCode(data.code, user, facts, true);
  if (!done?.ok) return;
  await sendMessage(TG_BOT_TOKEN, user.id, [
    '<b>Joined ✓</b>', '',
    `Your Telegram account is now locked to <b>${html(facts.title ?? String(chatId))}</b>.`,
    'Go back to MelaSeek. Accept the offer and pay into escrow.',
  ].join('\n'), JOINED_KEYBOARD);
  if (done.seller_telegram_id) {
    await sendMessage(TG_BOT_TOKEN, Number(done.seller_telegram_id), [
      '<b>Buyer accepted and joined</b>', '',
      `Channel: <b>${html(facts.title ?? String(chatId))}</b>`,
      `Transfer it to: <b>${html(displayName(user) ?? 'Buyer')}</b>` +
        (user.username ? ` · @${html(user.username)}` : ''),
      `Telegram id: <code>${user.id}</code>`,
      '',
      'After the buyer pays, transfer the channel to this exact account within 24 hours.',
    ].join('\n'));
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');

  // Only Telegram may call this. The secret is derived from the bot token, so
  // no extra secret has to be stored in two places.
  const expected = await webhookSecret(TG_BOT_TOKEN);
  const got = req.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
  if (!TG_BOT_TOKEN || got !== expected) {
    return new Response('forbidden', { status: 403 });
  }

  const update = await req.json().catch(() => null) as Update | null;
  if (!update) return new Response('ok');

  // ------------------------------------- owner / admin / bot changes --------
  // Telegram sends these only when the webhook asks for them. The bot keeps
  // the log, and a lost bot freezes a paid transfer for an admin.
  if (update.chat_member || update.my_chat_member) {
    const my = update.my_chat_member;
    const cm = update.chat_member;
    const chat = (my ?? cm)!.chat;
    const actor = (my ?? cm)!.from;
    const oldM = (my ?? cm)!.old_chat_member;
    const newM = (my ?? cm)!.new_chat_member;
    if (['channel', 'supergroup', 'group'].includes(chat.type ?? '')) {
      const me = await tgCall(TG_BOT_TOKEN, 'getMe', {});
      const botId = me.data?.result?.id as number | undefined;
      const oldStatus = oldM?.status ?? null;
      const newStatus = newM?.status ?? null;
      const subject = newM?.user ?? oldM?.user;
      const subjectIsBot = !!botId && subject?.id === botId;
      let event = 'member_changed';
      if (my) {
        event = ['left', 'kicked'].includes(newStatus ?? '')
          ? 'bot_removed'
          : newStatus === 'administrator'
            ? 'bot_admin'
            : 'bot_added';
      } else if (subjectIsBot && !['administrator', 'creator', 'member'].includes(newStatus ?? '')) {
        event = 'bot_removed';
      } else if (oldStatus !== 'creator' && newStatus === 'creator') {
        event = 'owner_changed';
      } else if (oldStatus === 'creator' && newStatus !== 'creator') {
        event = 'owner_changed';
      } else if ((oldStatus === 'administrator') !== (newStatus === 'administrator')) {
        event = 'admin_changed';
      }
      await applyChatEvent(event, chat, actor, subject, oldStatus, newStatus, (my ?? cm));
      // The owner change is checked at once, not on a tap and not 15 s later.
      if (event === 'owner_changed' && newStatus === 'creator' && subject && !subject.is_bot) {
        await notifyTransferVerified(chat.id, subject.id);
      } else if (!my && !subjectIsBot &&
                 ['member', 'administrator', 'creator'].includes(newStatus ?? '')) {
        // The buyer joined: lock the account and say "Joined ✓".
        await autoLockBuyer(chat.id, subject);
      }
    }
    return new Response('ok');
  }

  // ---------------------------------------------------------- /start CODE ----
  if (update.message?.text) {
    const text = update.message.text.trim();
    const chatId = update.message.chat.id;
    const from = update.message.from;
    if (!from) return new Response('ok');

    // "/start CODE" from the deep link, or a bare copied code.
    const match = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{4,64}))?\s*$/);
    const bare = /^[A-Za-z0-9]{6,12}$/.test(text) ? text : null;
    if (!match && !bare) {
      await sendMessage(TG_BOT_TOKEN, chatId, WELCOME);
      return new Response('ok');
    }
    const code = ((match?.[1] ?? bare) ?? '').toUpperCase();
    if (!code) {
      await sendMessage(TG_BOT_TOKEN, chatId, WELCOME);
      return new Response('ok');
    }

    // Profile-level Telegram link code? Try that first.
    const { data: linkData, error: linkErr } = await admin.rpc('telegram_link_open', {
      p_code: code, p_tg_id: from.id, p_tg_username: from.username ?? null,
    });
    const linkOpened = linkData as { ok?: boolean; error?: string; claimed_username?: string; mela_name?: string } | null;
    if (!linkErr && linkOpened?.ok) {
      await sendMessage(TG_BOT_TOKEN, chatId, [
        '<b>Link Telegram account</b>', '',
        `MelaSeek account: <b>${html(linkOpened.mela_name)}</b>`,
        `Telegram username to link: <b>@${html(linkOpened.claimed_username)}</b>`,
        '',
        '⚠️ <b>Only confirm if YOU started this in MelaSeek.</b>',
        'If you did not ask for this, close this chat and tell MelaSeek support.',
        '',
        `Code: <code>${html(code)}</code> · valid for 10 minutes, one use.`,
      ].join('\n'), {
        inline_keyboard: [[{ text: '✅ Confirm', callback_data: `linkconfirm:${code}` }]],
      });
      return new Response('ok');
    }

    const { data, error } = await admin.rpc('transfer_verify_open', {
      p_code: code, p_tg_id: from.id,
    });
    const opened = data as {
      ok?: boolean; error?: string; id?: string; role?: string;
      asset_ref?: string; chat_id?: number | null; chat_title?: string;
      mela_name?: string; deal_id?: string | null;
    } | null;

    // A server fault is not a bad code. Say so, and keep the detail in the log.
    if (error) {
      console.error(`transfer_verify_open(${code}) failed: ${error.message}`);
      await sendMessage(TG_BOT_TOKEN, chatId,
        '⚠️ MelaSeek cannot check codes right now. Your code is still saved. Try again in a minute.');
      return new Response('ok');
    }
    if (!opened?.ok) {
      await sendMessage(TG_BOT_TOKEN, chatId, `⚠️ ${html(opened?.error ?? 'This code is not valid.')}`);
      return new Response('ok');
    }

    // Resolve the chat now so the message can name the real channel and the
    // Confirm step has the creator id ready.
    let chatTitle = opened.chat_title ?? opened.asset_ref ?? 'your channel';
    let chatIdOnTelegram = opened.chat_id ?? null;
    if (opened.chat_id) {
      const facts = await readChatAdmins(TG_BOT_TOKEN, opened.chat_id);
      if (facts.ok) chatTitle = facts.title ?? chatTitle;
    }

    // Buyer before payment: joining the channel is the proof. Lock the id at
    // once when the account is already a member. Otherwise give one Join
    // button, and the chat_member update locks it when the buyer joins.
    if (opened.role === 'buyer' && opened.chat_id) {
      const joinFacts = await readChatAdmins(TG_BOT_TOKEN, opened.chat_id);
      if (!joinFacts.ok) {
        // A buyer is not the channel owner. Never ask a buyer to add the bot:
        // the seller gets that instruction, in the app and in the bot.
        await sendMessage(TG_BOT_TOKEN, chatId,
          '⚠️ MelaSeek cannot read the channel right now. Try again in a minute.');
        return new Response('ok');
      }
      const member = await tgCall(TG_BOT_TOKEN, 'getChatMember', {
        chat_id: joinFacts.chatId, user_id: from.id,
      });
      const status = member.data?.result?.status as string | undefined;
      const joined = ['creator', 'administrator', 'member'].includes(status ?? '')
        || (status === 'restricted' && member.data?.result?.is_member === true);
      if (joined) {
        const locked = await finishCode(code, from, joinFacts, true);
        if (!locked?.ok) {
          await sendMessage(TG_BOT_TOKEN, chatId,
            `⚠️ ${html(locked?.error ?? 'MelaSeek cannot finish the check right now. Try again in a minute.')}`);
          return new Response('ok');
        }
        await sendMessage(TG_BOT_TOKEN, chatId, [
          '<b>Joined ✓</b>', '',
          `Your Telegram account is now locked to <b>${html(joinFacts.title ?? chatTitle)}</b>.`,
          'Go back to MelaSeek. Accept the offer and pay into escrow.',
        ].join('\n'), JOINED_KEYBOARD);
        return new Response('ok');
      }
      await sendMessage(
        TG_BOT_TOKEN, chatId, joinText(joinFacts.title ?? chatTitle),
        joinKeyboard(joinLink(joinFacts), code),
      );
      return new Response('ok');
    }

    const body = [
      '<b>MelaSeek verification</b>',
      '',
      `MelaSeek account: <b>${html(opened.mela_name)}</b>`,
      `Channel: <b>${html(chatTitle)}</b>`,
      `You are proving: <b>${opened.role === 'seller' ? 'seller ownership' : 'buyer hand-over'}</b>`,
      '',
      '⚠️ <b>Only confirm if YOU started this in MelaSeek.</b>',
      'If you did not ask for this, close this chat and tell MelaSeek support. Do not press Confirm.',
      '',
      `Code: <code>${html(code)}</code> · valid for 10 minutes, one use.`,
    ].join('\n');

    await sendMessage(TG_BOT_TOKEN, chatId, body, {
      inline_keyboard: [[{ text: '✅ Confirm', callback_data: `confirm:${code}` }]],
    });
    return new Response('ok');
  }

  // ------------------------------------------------------------- Confirm -----
  if (update.callback_query) {
    const cq = update.callback_query;
    const from = cq.from;
    const raw = cq.data ?? '';
    // "I joined" is the same check as Confirm: read the member list live. A
    // join check keeps its buttons when the tap comes too early.
    const isJoinCheck = raw.startsWith('joined:');
    const data = isJoinCheck ? `confirm:${raw.slice('joined:'.length)}` : raw;
    const msg = cq.message;
    if (!from || !msg) {
      await answerCallback(TG_BOT_TOKEN, cq.id, 'This button is too old. Make a new code.');
      return new Response('ok');
    }
    if (data.startsWith('linkconfirm:')) {
      const lcode = data.slice('linkconfirm:'.length).toUpperCase();
      const { data: ldone, error: lerr } = await admin.rpc('telegram_link_finish', {
        p_code: lcode, p_tg_id: from.id, p_tg_username: from.username ?? null,
      });
      const lres = ldone as { ok?: boolean; error?: string; message?: string } | null;
      if (lerr) {
        await answerCallback(TG_BOT_TOKEN, cq.id, 'MelaSeek cannot finish right now. Try again in a minute.', true);
        return new Response('ok');
      }
      if (!lres?.ok) {
        await answerCallback(TG_BOT_TOKEN, cq.id, lres?.error ?? 'The check did not pass.', true);
        await editMessage(TG_BOT_TOKEN, msg.chat.id, msg.message_id,
          ['<b>Link Telegram account</b>', '', `❌ ${html(lres?.error ?? 'The check did not pass.')}`].join('\n'));
        return new Response('ok');
      }
      await answerCallback(TG_BOT_TOKEN, cq.id, 'Linked');
      await editMessage(TG_BOT_TOKEN, msg.chat.id, msg.message_id,
        ['<b>Link Telegram account</b>', '', '✅ ' + html(lres.message ?? 'Telegram account linked.'),
          '', `You: ${html(displayName(from) ?? 'Telegram account')}` + (from.username ? ` · @${html(from.username)}` : ''),
          `Telegram id: <code>${from.id}</code>`,
          'This code cannot be used again.'].join('\n'));
      return new Response('ok');
    }

    // The code expired before the person joined. Make a fresh one for the same
    // offer and show the join prompt again.
    if (data.startsWith('newjoin:')) {
      const oldCode = data.slice('newjoin:'.length).toUpperCase();
      const { data: row } = await admin.from('transfer_verify_codes')
        .select('user_id,deal_id,role,asset_type,asset_ref')
        .eq('code', oldCode)
        .maybeSingle();
      const old = row as {
        user_id: string | null; deal_id: string | null; role: string;
        asset_type: string; asset_ref: string;
      } | null;
      if (!old?.user_id || !old.deal_id) {
        await answerCallback(TG_BOT_TOKEN, cq.id,
          'This code is closed. Open MelaSeek and press Join and verify again.', true);
        return new Response('ok');
      }
      const { data: made, error: madeError } = await admin.rpc('transfer_create_verify_code', {
        p_user: old.user_id,
        p_deal: old.deal_id,
        p_role: old.role,
        p_asset_type: old.asset_type,
        p_asset_ref: old.asset_ref,
      });
      if (madeError) console.error(`transfer_create_verify_code(${oldCode}) failed: ${madeError.message}`);
      const fresh = made as { success?: boolean; code?: string; error?: string } | null;
      if (madeError || !fresh?.success || !fresh.code) {
        await answerCallback(TG_BOT_TOKEN, cq.id,
          fresh?.error ?? 'MelaSeek cannot make a new code now. Try again in a minute.', true);
        return new Response('ok');
      }
      const freshFacts = await readChatAdmins(TG_BOT_TOKEN, old.asset_ref);
      if (!freshFacts.ok) {
        await answerCallback(TG_BOT_TOKEN, cq.id,
          freshFacts.error ?? 'The bot cannot read the channel.', true);
        return new Response('ok');
      }
      await answerCallback(TG_BOT_TOKEN, cq.id, 'New code made');
      await sendMessage(
        TG_BOT_TOKEN, msg.chat.id, joinText(freshFacts.title ?? old.asset_ref),
        joinKeyboard(joinLink(freshFacts), fresh.code),
      );
      return new Response('ok');
    }

    if (!data.startsWith('confirm:')) {
      await answerCallback(TG_BOT_TOKEN, cq.id, 'Unknown action.');
      return new Response('ok');
    }
    const code = data.slice('confirm:'.length).toUpperCase();

    // Re-open (read only) to get the chat, then read the creator id live.
    const { data: opened, error: openError } = await admin.rpc('transfer_verify_open', {
      p_code: code, p_tg_id: from.id,
    });
    if (openError) console.error(`transfer_verify_open(${code}) failed: ${openError.message}`);
    const info = opened as {
      ok?: boolean; error?: string; chat_id?: number | null; chat_title?: string;
      role?: string; asset_ref?: string; seller_telegram_id?: string | null;
      deal_id?: string | null;
    } | null;

    if (!info?.ok) {
      const why = info?.error ?? 'This code is not valid.';
      if (isJoinCheck && /expired|closed/i.test(why)) {
        await answerCallback(TG_BOT_TOKEN, cq.id, 'This join code is closed.');
        await editMessage(
          TG_BOT_TOKEN, msg.chat.id, msg.message_id,
          [
            '<b>This join code is closed</b>', '',
            'Press the button to make a new one. Your deal is still open.',
          ].join('\n'),
          { inline_keyboard: [[{ text: '🔄 Get a new code', callback_data: `newjoin:${code}` }]] },
        );
        return new Response('ok');
      }
      await answerCallback(TG_BOT_TOKEN, cq.id, why, true);
      return new Response('ok');
    }

    const chatRef = info.chat_id ?? info.asset_ref ?? '';
    const facts = await readChatAdmins(TG_BOT_TOKEN, chatRef);
    if (!facts.ok) {
      await answerCallback(
        TG_BOT_TOKEN,
        cq.id,
        isJoinCheck
          ? 'MelaSeek cannot read the channel now. Try again in a minute.'
          : (facts.error ?? 'The bot cannot read this chat.'),
        true,
      );
      return new Response('ok');
    }

    // The seller keeps no special rule: the creator id is the proof of the
    // transfer. The SQL function still takes the flag and ignores it.
    const sellerAdmin = false;

    // getChatMember is the membership proof for the buyer before payment.
    const member = await tgCall(TG_BOT_TOKEN, 'getChatMember', {
      chat_id: facts.chatId, user_id: from.id,
    });
    const memberStatus = member.data?.result?.status as string | undefined;
    const isMember = ['creator', 'administrator', 'member'].includes(memberStatus ?? '')
      || (memberStatus === 'restricted' && member.data?.result?.is_member === true);

    const { data: done, error: finishError } = await admin.rpc('transfer_verify_finish', {
      p_code: code,
      p_tg_id: from.id,
      p_tg_username: from.username ?? null,
      p_creator_id: facts.creatorId,
      p_seller_admin: sellerAdmin,
      p_chat_id: facts.chatId,
      p_chat_title: facts.title,
      p_is_member: isMember,
      p_tg_name: displayName(from),
    });
    if (finishError) console.error(`transfer_verify_finish(${code}) failed: ${finishError.message}`);
    const result = done as {
      ok?: boolean; error?: string; message?: string; locked?: boolean;
      username?: string; seller_telegram_id?: string | null;
    } | null;

    if (finishError) {
      await answerCallback(TG_BOT_TOKEN, cq.id,
        'MelaSeek cannot finish the check right now. Try again in a minute.', true);
      return new Response('ok');
    }
    if (!result?.ok) {
      const why = result?.error ?? 'The check did not pass.';
      if (isJoinCheck) {
        // Not joined, or the code ran out: the person must be able to try again.
        if (/expired|closed/i.test(why)) {
          await answerCallback(TG_BOT_TOKEN, cq.id, 'This join code is closed.');
          await editMessage(
            TG_BOT_TOKEN, msg.chat.id, msg.message_id,
            [
              '<b>This join code is closed</b>', '',
              'Press the button to make a new one. Your deal is still open.',
            ].join('\n'),
            { inline_keyboard: [[{ text: '🔄 Get a new code', callback_data: `newjoin:${code}` }]] },
          );
          return new Response('ok');
        }
        await answerCallback(TG_BOT_TOKEN, cq.id, 'Not joined yet');
        await editMessage(
          TG_BOT_TOKEN, msg.chat.id, msg.message_id,
          joinText(facts.title ?? info.asset_ref ?? 'the channel', true),
          joinKeyboard(joinLink(facts), code),
        );
        return new Response('ok');
      }
      await answerCallback(TG_BOT_TOKEN, cq.id, why, true);
      await editMessage(
        TG_BOT_TOKEN, msg.chat.id, msg.message_id,
        ['<b>MelaSeek verification</b>', '', `❌ ${html(why)}`].join('\n'),
      );
      return new Response('ok');
    }

    await answerCallback(TG_BOT_TOKEN, cq.id, isJoinCheck ? 'Joined' : 'Confirmed');
    if (isJoinCheck) {
      // One clear end state, and one button back to MelaSeek.
      await editMessage(
        TG_BOT_TOKEN, msg.chat.id, msg.message_id,
        [
          '<b>Joined ✓</b>',
          '',
          `Your Telegram account is now locked to <b>${html(facts.title ?? info.asset_ref ?? 'the channel')}</b>.`,
          'Go back to MelaSeek. Accept the offer and pay into escrow.',
        ].join('\n'),
        JOINED_KEYBOARD,
      );
    } else {
      await editMessage(
        TG_BOT_TOKEN, msg.chat.id, msg.message_id,
        [
          '<b>MelaSeek verification</b>',
          '',
          `✅ ${html(facts.title ?? info.asset_ref ?? 'channel')}`,
          html(result.message ?? 'Verified. Go back to MelaSeek.'),
          '',
          `You: ${html(displayName(from) ?? 'Telegram account')}` +
            (from.username ? ` · @${html(from.username)}` : ''),
          `Telegram id: <code>${from.id}</code>`,
          'This code cannot be used again.',
        ].join('\n'),
      );
    }

    // Tell the seller, in Telegram, exactly who must receive the channel.
    if (result.locked && result.seller_telegram_id) {
      await sendMessage(
        TG_BOT_TOKEN,
        Number(result.seller_telegram_id),
        [
          '<b>Buyer account locked</b>',
          '',
          `Channel: <b>${html(facts.title ?? info.asset_ref ?? 'channel')}</b>`,
          `Transfer it to: <b>${html(displayName(from) ?? 'Buyer')}</b>` +
            (from.username ? ` · @${html(from.username)}` : ''),
          `Telegram id: <code>${from.id}</code>`,
          '',
          'This exact account is locked to the deal. Do not transfer to anyone else.',
          'Keep @MelaSeek_verify_bot as an admin. If the bot is removed, the money freezes for support review.',
        ].join('\n'),
      );
    }
    return new Response('ok');
  }

  // Retire the webhook of a bot that was replaced.
  return new Response('ok');
});
