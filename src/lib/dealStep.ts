import type { ChatInfo, TransferRow } from '@/lib/transfer';
import { TELEGRAM_BOT_USERNAME } from '@/lib/transfer';

/**
 * The deal card shows a summary, ONE current step and ONE big action.
 * This file is the only place that decides which step a person sees.
 *
 * It is pure: no network, no state. The escrow rules stay on the server.
 */

export type Side = 'seller' | 'buyer' | 'other';

export type ActionKind =
  | 'none'
  | 'link' // open the channel in Telegram
  | 'telegram' // add the Telegram account (code in the bot)
  | 'accept' // payee accepts the buyer's offer
  | 'check' // re-run the bot-admin check
  | 'pay' // payer accepts and pays
  | 'deliver' // plain escrow: seller marks it delivered
  | 'release'; // payer releases the money

export interface StepAction {
  kind: ActionKind;
  label: string;
  href?: string | null;
}

export interface StepModel {
  heading: string;
  /** At most two short sentences. */
  body?: string | null;
  /** Numbered taps, used only by the seller hand-over step. */
  numbers?: string[] | null;
  /** Large buyer card for the seller. */
  buyer?: { name: string; username: string | null } | null;
  /** ISO deadline; the card counts it down. */
  deadline?: string | null;
  /** One warning line. */
  warning?: string | null;
  action?: StepAction | null;
  tone: 'normal' | 'good' | 'danger';
  gate?: { dealId: string; name: string; photo: string | null; adminHref: string } | null;
  /** The step is finished; the card shows a tick. */
  done?: boolean;
}

export interface DealLike {
  id: string;
  title: string | null;
  amount: number | string;
  status: string;
  note?: string | null;
}

export interface StepInput {
  deal: DealLike;
  transfer: TransferRow | null;
  chat: ChatInfo | null;
  side: Side;
  /** True when I wrote this offer, so a waiting step has no button. */
  isCreator: boolean;
  /** The price already written for people, for example "ETB 1,200.00". */
  amountLabel: string;
}

const BOT_WARNING = "Don't remove the MelaSeek bot.";

const isTelegram = (t: TransferRow | null) =>
  !!t && (t.method === 'telegram_channel' || t.method === 'telegram_group');

const handleOf = (t: TransferRow | null) =>
  t?.buyer_tg_username ? `@${t.buyer_tg_username}` : null;

export function dealStep({ deal, transfer: t, chat, side, isCreator, amountLabel }: StepInput): StepModel {
  const tg = isTelegram(t);
  const handle = handleOf(t);
  const buyerName = t?.buyer_tg_name || handle || 'The buyer';
  const channel = chat?.title || t?.asset_chat_title || t?.asset_ref || 'the channel';
  const openLink = chat?.link
    || (t?.asset_ref ? `https://t.me/${t.asset_ref.replace(/^@/, '')}` : null);
  const transferDeadline = t?.transfer_deadline ?? null;
  const reviewDeadline = t?.review_deadline ?? null;

  // Frozen states come first: they override the normal step.
  if (deal.status === 'disputed' || t?.status === 'disputed') {
    return {
      heading: 'In dispute',
      body: 'MelaSeek support decides this deal. The money is frozen until then.',
      tone: 'danger',
    };
  }
  if (deal.status === 'held' || t?.status === 'held') {
    return {
      heading: t?.bot_removed_at ? 'Frozen: the bot was removed' : 'Frozen for review',
      body: t?.bot_removed_at
        ? 'MelaSeek support checks who owns the channel now. The money stays frozen until then.'
        : 'MelaSeek support is checking this deal. Keep every account as it is.',
      tone: 'danger',
    };
  }
  if (t?.status === 'refunded' || deal.status === 'refunded') {
    return { heading: 'Refunded', body: 'The money went back to the buyer.', tone: 'good', done: true };
  }

  // Ownership is proven: both sides read the same confirmation.
  // A Telegram channel or group pays by itself, so the buyer has no button.
  const confirmed = tg && (deal.status === 'delivered' || deal.status === 'paid')
    && ['review_window', 'release_due', 'transfer_verified', 'admin_approved'].includes(t?.status ?? '');
  if (confirmed) {
    return {
      heading: 'Ownership confirmed',
      tone: 'good',
      done: true,
      body: side === 'buyer'
        ? `You own ${channel}. MelaSeek pays the seller now. You do not need to press anything.`
        : `The buyer owns ${channel}. The money comes to your wallet now.`,
      deadline: null,
      action: null,
    };
  }

  // The deal is finished.
  if (deal.status === 'released' || t?.status === 'released') {
    return {
      heading: 'Deal complete',
      tone: 'good',
      done: true,
      body: side === 'buyer'
        ? `You own ${channel}. The seller was paid.`
        : 'The money is in your MelaSeek wallet.',
    };
  }

  // ---------- before payment ----------
  if (deal.status === 'pending') {
    if (side === 'seller') {
      // A buyer's offer waits for one Accept from the seller. An offer the
      // seller wrote is never shown to the seller as "Accept offer".
      if (tg && !t?.ownership_verified_at && !isCreator && !t?.seller_accepted_at) {
        return {
          heading: 'Accept the offer',
          body: 'Accept first. Then add the bot and verify ownership.',
          tone: 'normal',
          action: { kind: 'accept', label: 'Accept offer' },
        };
      }
      if (tg && !t?.ownership_verified_at) {
        const adminHref = t?.method === 'telegram_group'
          ? `https://t.me/${TELEGRAM_BOT_USERNAME}?startgroup&admin=invite_users`
          : `https://t.me/${TELEGRAM_BOT_USERNAME}?startchannel&admin=post_messages+invite_users`;
        const c = chat as { photo_url?: string | null; photo?: string | null } | null;
        return {
          heading: 'Make the bot an administrator',
          tone: 'normal',
          gate: { dealId: deal.id, name: channel, photo: c?.photo_url ?? c?.photo ?? null, adminHref },
          action: { kind: 'check', label: 'Check' },
        };
      }
      return {
        heading: 'Waiting for the buyer',
        body: 'The buyer pays next. The money is held by MelaSeek until you hand over the channel.',
        tone: 'normal',
        action: tg ? null : (isCreator ? null : { kind: 'accept', label: 'Accept the offer' }),
      };
    }
    if (side === 'buyer') {
      if (tg && !t?.ownership_verified_at) {
        return {
          heading: 'Waiting for the seller to verify ownership',
          body: 'The seller must add the bot and verify ownership first. You can cancel the offer meanwhile.',
          tone: 'normal',
          action: null,
        };
      }
      if (tg && !t?.buyer_locked_at) {
        return {
          heading: 'Join the channel',
          body: 'Open the channel with your Telegram account. The bot locks your account to this deal.',
          tone: 'normal',
          action: { kind: 'telegram', label: 'Join and verify' },
        };
      }
      return {
        heading: 'Pay to start the transfer',
        body: 'MelaSeek holds your money. The seller gets it after you own the channel.',
        tone: 'normal',
        action: { kind: 'pay', label: `Pay ${amountLabel}` },
      };
    }
    return { heading: 'Offer sent', body: 'Waiting for an answer.', tone: 'normal' };
  }

  // ---------- after payment ----------
  if (deal.status === 'paid') {
    if (tg) {
      if (side === 'seller') {
        return {
          heading: 'Your turn: transfer the channel',
          tone: 'normal',
          buyer: { name: buyerName, username: handle },
          action: { kind: 'link', label: 'Open channel in Telegram', href: openLink },
          numbers: [
            'Open the channel, then Edit → Administrators.',
            `Add ${handle || buyerName} as admin and turn on all rights.`,
            'Open their rights → "Transfer Channel Ownership".',
          ],
          deadline: transferDeadline,
          warning: BOT_WARNING,
        };
      }
      // The bot reminder is for the seller only: the buyer must not touch it.
      return {
        heading: 'Waiting for the seller to transfer',
        body: 'MelaSeek watches the channel. You do not need to do anything.',
        tone: 'normal',
        deadline: transferDeadline,
      };
    }
    if (side === 'seller') {
      return {
        heading: 'Deliver the account',
        body: 'Send the details to the buyer. Then mark the deal as delivered.',
        tone: 'normal',
        action: { kind: 'deliver', label: 'Mark as delivered' },
      };
    }
    return {
      heading: 'Waiting for the seller',
      body: 'The seller has the money in escrow. Check the account before you release it.',
      tone: 'normal',
      action: { kind: 'release', label: 'Release the money' },
    };
  }

  if (deal.status === 'delivered') {
    return side === 'buyer'
      ? {
        heading: 'Check and release',
        body: 'The seller says the account is yours. Release the money only when it is true.',
        tone: 'normal',
        action: { kind: 'release', label: 'Confirm and release' },
      }
      : {
        heading: 'Waiting for the buyer',
        body: 'The buyer checks the account and releases the money.',
        tone: 'normal',
      };
  }

  return { heading: 'Deal closed', body: 'Nothing to do here.', tone: 'normal' };
}

/** "23h 59m left", or null. Kept here so the card and the tests agree. */
export function timeLeft(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 'Time is up';
  const hours = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
  return hours > 0 ? `${hours}h ${mins}m left` : `${Math.max(1, mins)}m left`;
}
