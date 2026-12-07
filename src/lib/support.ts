import type { NavigateFunction } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { orderCode } from '@/lib/utils';

/**
 * Support lives in the app, not in Telegram.
 *
 * Every support entry point opens the 1:1 chat with the official @shega
 * account and pre-fills the composer with what the person should not have to
 * type: the short order code and the product. They add the issue and send.
 */
export const SUPPORT_USERNAME = 'shega';

export interface SupportContext {
  orderId?: string | null;
  product?: string | null;
}

/**
 * The first line of the message. Kept on one line on purpose: the composer is
 * a single-line input, so a newline would be swallowed by the browser.
 */
export const supportDraft = ({ orderId, product }: SupportContext = {}) => {
  const bits: string[] = [];
  if (orderId) bits.push(`Order ${orderCode(orderId)}`);
  if (product) bits.push(product.trim());
  const head = bits.length ? `Hi Shega support — ${bits.join(' · ')}.` : 'Hi Shega support.';
  return `${head} Issue: `;
};

/** The official account's id, or null when the account is not reachable. */
const supportUserId = async (): Promise<string | null> => {
  const { data } = await supabase.rpc('search_users', { p_query: SUPPORT_USERNAME });
  const res = data as { users?: Array<{ id: string; username?: string | null }> } | null;
  const hit = (res?.users ?? []).find(
    (u) => (u.username ?? '').trim().toLowerCase() === SUPPORT_USERNAME
  );
  if (hit?.id) return hit.id;

  // Older/newer deployments differ in which lookup exists; this one is the
  // same resolver Send Money uses.
  const { data: alt } = await supabase.rpc('resolve_transfer_recipient', {
    p_input: SUPPORT_USERNAME,
  });
  const a = alt as { found?: boolean; id?: string } | null;
  return a?.found && a.id ? a.id : null;
};

/**
 * Open (or reuse) the support chat with the details already in the box.
 * Throws a message the caller can show as a toast.
 */
export async function openSupportChat(
  nav: NavigateFunction,
  context: SupportContext = {}
): Promise<void> {
  const person = await supportUserId();
  if (!person) throw new Error('Support is unavailable right now. Try again in a moment.');

  const { data, error } = await supabase.rpc('start_direct_conversation', { p_user: person });
  if (error) throw new Error(error.message);

  const res = data as { conversation_id?: string; error?: string } | null;
  if (res?.error) throw new Error(res.error);
  if (!res?.conversation_id) throw new Error('Could not open the support chat');

  nav(`/chat/${res.conversation_id}`, { state: { draft: supportDraft(context) } });
}
