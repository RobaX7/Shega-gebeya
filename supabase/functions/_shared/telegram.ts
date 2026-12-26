// Shared Telegram helpers for transfer-verify and the bot webhook.
// The bot token stays on the server. Nothing here is reachable from a browser.

export const TG_BOT = (token: string, method: string) =>
  `https://api.telegram.org/bot${token}/${method}`;

export async function tgCall(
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
export function telegramTarget(ref: string): string | null {
  const raw = (ref ?? '').trim();
  if (!raw) return null;
  if (/^-?\d{5,}$/.test(raw)) return raw;
  const link = raw.match(/t\.me\/(?:joinchat\/)?([A-Za-z0-9_+-]{3,})/i);
  const name = link ? link[1] : raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return null;
  return `@${name}`;
}

export interface ChatFacts {
  ok: boolean;
  chatId: number | null;
  title: string | null;
  username: string | null;
  creatorId: number | null;
  adminIds: string[];
  error?: string;
}

/** Read the chat and its admin list. The creator id is the numeric proof. */
export async function readChatAdmins(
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
export async function botIsAdmin(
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
export async function webhookSecret(token: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

export async function sendMessage(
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

export async function editMessage(
  token: string,
  chatId: number,
  messageId: number,
  text: string,
): Promise<void> {
  await tgCall(token, 'editMessageText', {
    chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
  });
}

export async function answerCallback(
  token: string,
  id: string,
  text: string,
  alert = false,
): Promise<void> {
  await tgCall(token, 'answerCallbackQuery', {
    callback_query_id: id, text: text.slice(0, 190), show_alert: alert,
  });
}

export const html = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
