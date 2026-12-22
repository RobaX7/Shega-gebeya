import type { NavigateFunction } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { orderCode } from '@/lib/utils';

/**
 * Support lives in the app, not in Telegram.
 *
 * Every support entry point opens the 1:1 chat with the official account and
 * pre-fills the composer with what the person should not have to type: the
 * short order code and the product. They add the issue and send.
 *
 * The official account is looked up by handle. Both verified handles from the
 * profile migrations are tried, and the person signed in is always skipped:
 * `start_direct_conversation` refuses a chat with yourself, so a lookup that
 * landed on your own profile used to fail with the SQL wording
 * "Pick another person".
 */
export const SUPPORT_HANDLES = ['shega', 'robel'] as const;

/** The storefront profile name, used when the account has no username yet. */
const BUSINESS_NAME = 'shega gebeya';

export interface SupportContext {
  orderId?: string | null;
  product?: string | null;
}

/**
 * The draft, one detail per line, the way it was typed on the phone:
 *
 *   Hi MelaSeek support 👋
 *   Order: SG-FY9Z-BT27
 *   Issue: 
 *
 * The composer is a multi-line box (Enter = newline), so the person lands on
 * the "Issue:" line with the caret after the space and just types.
 */
export const supportDraft = ({ orderId, product }: SupportContext = {}) => {
  const lines = ['Hi MelaSeek support 👋'];
  if (orderId) lines.push(`Order: ${orderCode(orderId)}`);
  if (product) lines.push(`Item: ${product.trim()}`);
  lines.push('Issue: ');
  return lines.join('\n');
};

const norm = (value?: string | null) => (value ?? '').trim().toLowerCase().replace(/^@/, '');

interface SupportAccount {
  id: string;
  handle: string;
}

/**
 * One account, by handle. Never throws: an RPC that is missing or refuses is
 * just "not found", so the next handle (or the caller's message) takes over.
 */
const lookup = async (handle: string): Promise<{ id: string; isSelf: boolean } | null> => {
  try {
    const { data, error } = await supabase.rpc('search_users', { p_query: handle });
    if (!error && data) {
      const list = (Array.isArray(data) ? data : (data as { users?: unknown }).users) as
        | Array<{ id?: string; username?: string | null; full_name?: string | null }>
        | undefined;
      const hit = Array.isArray(list)
        ? list.find(
            (u) =>
              u?.id &&
              (norm(u.username) === handle ||
                // The official storefront may not carry a username yet.
                (handle === 'shega' && norm(u.full_name) === BUSINESS_NAME))
          )
        : undefined;
      // search_users never returns the person asking, so this hit is safe.
      if (hit?.id) return { id: hit.id, isSelf: false };
    }
  } catch {
    /* fall through to the transfer resolver */
  }

  try {
    const { data } = await supabase.rpc('resolve_transfer_recipient', { p_input: handle });
    const res = data as { found?: boolean; id?: string; is_self?: boolean } | null;
    if (res?.found && res.id) return { id: res.id, isSelf: res.is_self === true };
  } catch {
    /* nothing else to try */
  }

  return null;
};

/**
 * The official account to message. `selfOnly` is true when the only matches
 * are the person signed in: they are the support account, so there is no one
 * to message (a chat with yourself cannot exist).
 */
const supportAccount = async (): Promise<{
  account: SupportAccount | null;
  selfOnly: boolean;
}> => {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  let selfOnly = false;
  for (const handle of SUPPORT_HANDLES) {
    const hit = await lookup(handle);
    if (!hit) continue;
    if (hit.isSelf || (user?.id && hit.id === user.id)) {
      selfOnly = true;
      continue;
    }
    return { account: { id: hit.id, handle }, selfOnly };
  }
  return { account: null, selfOnly };
};

/**
 * Open (or reuse) the support chat with the details already in the box.
 * Throws a message the caller can show as a toast.
 */
export async function openSupportChat(
  nav: NavigateFunction,
  context: SupportContext = {}
): Promise<void> {
  const { account, selfOnly } = await supportAccount();
  if (!account) {
    throw new Error(
      selfOnly
        ? 'You are signed in as the MelaSeek support account, so there is no support chat to open.'
        : "Support chat isn't available right now. Please try again in a moment."
    );
  }

  const { data, error } = await supabase.rpc('start_direct_conversation', { p_user: account.id });
  if (error) {
    console.warn('[support] start_direct_conversation failed', error.message);
    throw new Error('Could not open the support chat. Please try again.');
  }

  const res = data as { conversation_id?: string; error?: string } | null;
  if (res?.error) {
    // SQL wording is for the logs, not for a buyer.
    console.warn('[support] start_direct_conversation rejected:', res.error);
    throw new Error('Could not open the support chat. Please try again.');
  }
  if (!res?.conversation_id) throw new Error('Could not open the support chat. Please try again.');

  nav(`/chat/${res.conversation_id}`, { state: { draft: supportDraft(context) } });
}
