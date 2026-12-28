import { createPortal } from 'react-dom';
import { X, Copy, Loader2 } from 'lucide-react';
import { birr, dealCode } from '@/lib/utils';
import type { ChatInfo, TransferRow } from '@/lib/transfer';

/**
 * The deal details popup: a short deal id with one Copy button, and the facts
 * in four boxes (Channel, Payment, Buyer and seller, Timeline).
 * No rules live here; the panel passes the rows the server gave it.
 */

export interface DetailAuditRow {
  id: number;
  action: string;
  detail: { reason?: string; note?: string } | null;
  created_at: string;
}

export interface DealDetailsDeal {
  id: string;
  title: string | null;
  amount: number | string;
  status: string;
  buyer_id: string;
  seller_id: string;
  created_at: string;
}

const LABEL: Record<string, string> = {
  pending: 'Offer sent',
  paid: 'Funded in escrow',
  delivered: 'Delivered',
  released: 'Released — deal complete',
  refunded: 'Refunded to buyer',
  disputed: 'In dispute — escrow frozen',
  declined: 'Declined',
  expired: 'Expired',
  superseded: 'Superseded by a counter-offer',
  cancelled: 'Offer withdrawn',
};

export const methodLabel = (m: string | null | undefined) => {
  const map: Record<string, string> = {
    telegram_channel: 'Telegram channel transfer',
    telegram_group: 'Telegram group transfer',
    discord: 'Discord transfer',
    github: 'GitHub transfer',
    youtube: 'YouTube transfer',
    domain: 'Domain transfer',
    telegram_bot: 'Telegram bot transfer',
  };
  return m ? (map[m] ?? m) : 'Standard escrow';
};

export interface DealDetailsSheetProps {
  deal: DealDetailsDeal;
  transfer: TransferRow | null;
  chat: ChatInfo | null;
  audit: DetailAuditRow[] | null;
  busy: boolean;
  me: string;
  peerName?: string;
  onCopy: (text: string) => void;
  onClose: () => void;
}

export default function DealDetailsSheet({
  deal, transfer, chat, audit, busy, me, peerName, onCopy, onClose,
}: DealDetailsSheetProps) {
  const title = chat?.title || transfer?.asset_chat_title || transfer?.asset_ref || deal.title || 'Not available';
  const tmeLink = transfer?.asset_ref
    ? `https://t.me/${String(transfer.asset_ref).replace(/^@/, '')}`
    : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[96] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Deal details"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-[22px] bg-surface p-4 sheet-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {chat?.photo_url ? (
              <img
                src={chat.photo_url}
                alt=""
                className="w-12 h-12 rounded-full object-cover ring-1 ring-hairline/[0.08] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-accent/12 text-accent flex items-center justify-center text-[17px] font-extrabold shrink-0">
                {title.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[15px] font-bold text-fg truncate">{title}</p>
              <p className={`text-[11.5px] truncate ${deal.status === 'released' ? 'text-accent font-semibold' : 'text-muted'}`}>
                {LABEL[deal.status] ?? deal.status}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 -mt-1 -mr-1 rounded-full text-muted flex items-center justify-center shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* The short ID is what a person reads to support. Copy keeps the full
            id, so support finds the exact row. */}
        <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-surface2/60 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Deal ID</p>
            <p className="mt-0.5 font-mono text-[13px] font-extrabold text-fg">
              {dealCode(deal.id) || 'Not available'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCopy(deal.id)}
            className="shrink-0 h-9 px-3 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center gap-1.5 active:scale-95"
          >
            <Copy size={12} /> Copy
          </button>
        </div>

        <div className="mt-2 space-y-2 text-[12.5px]">
          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Channel</p>
            <p className="mt-1 font-semibold text-fg break-words">{title}</p>
            {chat?.link ? (
              <a href={chat.link} target="_blank" rel="noreferrer" className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all">
                {chat.link}
              </a>
            ) : tmeLink ? (
              <a href={tmeLink} target="_blank" rel="noreferrer" className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all">
                {tmeLink}
              </a>
            ) : null}
            {transfer?.asset_chat_id && (
              <p className="mt-0.5 text-[11px] text-muted">Channel ID {transfer.asset_chat_id}</p>
            )}
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Payment</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-muted">Amount</span>
              <span className="font-bold text-fg tabular-nums">{birr(Number(deal.amount))}</span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted">Method</span>
              <span className="font-semibold text-fg text-right">{methodLabel(transfer?.method)}</span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted">Status</span>
              <span className={`font-semibold text-right ${deal.status === 'released' ? 'text-accent' : 'text-fg'}`}>
                {LABEL[deal.status] ?? deal.status ?? 'Not available'}
              </span>
            </p>
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Buyer and seller</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-muted shrink-0">Buyer</span>
              <span className="font-semibold text-fg text-right break-words">
                {deal.buyer_id === me
                  ? `You${transfer?.buyer_tg_username ? ` @${transfer.buyer_tg_username}` : ''}`
                  : (peerName || 'Buyer')}
              </span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted shrink-0">Seller</span>
              <span className="font-semibold text-fg text-right break-words">
                {deal.seller_id === me ? 'You' : (peerName || 'Seller')}
              </span>
            </p>
            {transfer?.buyer_telegram_id && (
              <p className="mt-0.5 flex items-baseline justify-between gap-3">
                <span className="text-muted shrink-0">Buyer Telegram</span>
                <span className="font-semibold text-fg text-right tabular-nums">{transfer.buyer_telegram_id}</span>
              </p>
            )}
            {transfer?.seller_telegram_id && (
              <p className="mt-0.5 flex items-baseline justify-between gap-3">
                <span className="text-muted shrink-0">Seller Telegram</span>
                <span className="font-semibold text-fg text-right tabular-nums">{transfer.seller_telegram_id}</span>
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Timeline</p>
            <p className="mt-1 text-[11px] text-muted">
              Offer sent: <span className="font-semibold text-fg">{deal.created_at ? new Date(deal.created_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Ownership verified: <span className="font-semibold text-fg">{transfer?.ownership_verified_at ? new Date(transfer.ownership_verified_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Transfer checked: <span className="font-semibold text-fg">{transfer?.transfer_verified_at ? new Date(transfer.transfer_verified_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Review started: <span className="font-semibold text-fg">{transfer?.review_started_at ? new Date(transfer.review_started_at).toLocaleString() : 'Not available'}</span>
            </p>
            {transfer?.bot_removed_at && (
              <p className="mt-0.5 text-[11px] text-muted">
                Bot removed: <span className="font-semibold text-fg">{new Date(transfer.bot_removed_at).toLocaleString()}</span>
              </p>
            )}
            {busy && (
              <p className="mt-1.5 text-[11px] text-muted flex items-center gap-1.5">
                <Loader2 size={11} className="animate-spin" /> Loading the log…
              </p>
            )}
            {!busy && (audit && audit.length > 0) && (
              <div className="mt-1.5 space-y-1">
                {audit.map((row) => (
                  <div key={row.id} className="rounded-xl bg-surface/70 p-2">
                    <p className="text-[10.5px] font-semibold text-fg break-words">
                      {row.action.replace('status:', 'Now: ').replace(/_/g, ' ')}
                    </p>
                    {row.detail?.reason && (
                      <p className="text-[10px] text-muted break-words">{row.detail.reason}</p>
                    )}
                    {row.detail?.note && (
                      <p className="text-[10px] text-muted break-words">{row.detail.note}</p>
                    )}
                    <p className="text-[9.5px] text-faint">{new Date(row.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
            {transfer?.last_check?.reason && (
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted break-words">
                Last check: {transfer.last_check.reason}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 h-10 w-full rounded-2xl bg-surface2 text-fg text-[13px] font-bold"
        >
          Close
        </button>
      </div>
    </div>,
    document.body,
  );
}
