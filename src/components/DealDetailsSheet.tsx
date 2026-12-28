import { createPortal } from 'react-dom';
import { X, Copy, Loader2, ChevronDown } from 'lucide-react';
import { birr, dealCode } from '@/lib/utils';
import type { ChatInfo, TransferRow } from '@/lib/transfer';

/**
 * The deal details popup.
 *
 * First view: channel photo and name, status, short deal id with one Copy
 * button, the amount, the date, the buyer and the seller.
 * Everything else (Telegram ids, channel id, timeline, audit) sits under
 * "More", with friendly labels and no repeated rows.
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
  pending: 'Offer open',
  paid: 'In escrow',
  delivered: 'In review',
  released: 'Deal complete ✓',
  refunded: 'Refunded to buyer',
  disputed: 'In dispute — money frozen',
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

/** "Bot removed" and "status:paid" read as plain words. */
const actionLabel = (action: string) =>
  action.replace('status:', 'Now: ').replace(/_/g, ' ');

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString() : null;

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
  const complete = deal.status === 'released';

  const buyerName = deal.buyer_id === me
    ? `You${transfer?.buyer_tg_username ? ` @${transfer.buyer_tg_username}` : ''}`
    : (peerName || 'Buyer');
  const sellerName = deal.seller_id === me ? 'You' : (peerName || 'Seller');

  const timeline: Array<[string, string | null]> = [
    ['Ownership proved', when(transfer?.ownership_verified_at)],
    ['Transfer checked', when(transfer?.transfer_verified_at)],
    ['Review started', when(transfer?.review_started_at)],
    ['Bot removed', when(transfer?.bot_removed_at)],
  ].filter((row): row is [string, string] => !!row[1]);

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
        {/* ---------- channel and status ---------- */}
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
              <p className={`text-[11.5px] font-semibold truncate ${complete ? 'text-accent' : deal.status === 'disputed' ? 'text-danger' : 'text-muted'}`}>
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

        {/* ---------- short id ---------- */}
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

        {/* ---------- the four facts ---------- */}
        <div className="mt-2 rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3 text-[12.5px]">
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-muted">Amount</span>
            <span className={`font-bold tabular-nums ${complete ? 'text-accent' : 'text-fg'}`}>
              {birr(Number(deal.amount))}
            </span>
          </p>
          <p className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-muted shrink-0">Date</span>
            <span className="font-semibold text-fg text-right">
              {deal.created_at ? new Date(deal.created_at).toLocaleDateString() : 'Not available'}
            </span>
          </p>
          <p className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-muted shrink-0">Buyer</span>
            <span className="font-semibold text-fg text-right break-words">{buyerName}</span>
          </p>
          <p className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-muted shrink-0">Seller</span>
            <span className="font-semibold text-fg text-right break-words">{sellerName}</span>
          </p>
        </div>

        {/* ---------- everything else, folded ---------- */}
        <details className="group mt-2 rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06]">
          <summary className="list-none cursor-pointer flex items-center justify-between gap-2 px-3 py-2.5 text-[12.5px] font-bold text-fg [&::-webkit-details-marker]:hidden">
            More
            <ChevronDown size={14} className="text-muted transition group-open:rotate-180" />
          </summary>

          <div className="px-3 pb-3 space-y-2 text-[12px]">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Channel</p>
              {chat?.link ? (
                <a href={chat.link} target="_blank" rel="noreferrer" className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all">
                  {chat.link}
                </a>
              ) : tmeLink ? (
                <a href={tmeLink} target="_blank" rel="noreferrer" className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all">
                  {tmeLink}
                </a>
              ) : (
                <p className="mt-0.5 text-[11.5px] text-muted">Not available</p>
              )}
              {transfer?.asset_chat_id && (
                <p className="mt-0.5 text-[11px] text-muted">Channel ID {transfer.asset_chat_id}</p>
              )}
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Payment</p>
              <p className="mt-0.5 text-[11.5px] text-muted">
                Method: <span className="font-semibold text-fg">{methodLabel(transfer?.method)}</span>
              </p>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">People</p>
              {transfer?.buyer_telegram_id && (
                <p className="mt-0.5 flex items-baseline justify-between gap-3">
                  <span className="text-muted shrink-0">Buyer Telegram ID</span>
                  <span className="font-semibold text-fg text-right tabular-nums">{transfer.buyer_telegram_id}</span>
                </p>
              )}
              {transfer?.seller_telegram_id && (
                <p className="mt-0.5 flex items-baseline justify-between gap-3">
                  <span className="text-muted shrink-0">Seller Telegram ID</span>
                  <span className="font-semibold text-fg text-right tabular-nums">{transfer.seller_telegram_id}</span>
                </p>
              )}
              {!transfer?.buyer_telegram_id && !transfer?.seller_telegram_id && (
                <p className="mt-0.5 text-[11.5px] text-muted">Not available</p>
              )}
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Timeline</p>
              {timeline.length === 0 && (
                <p className="mt-0.5 text-[11.5px] text-muted">Not available</p>
              )}
              {timeline.map(([label, value]) => (
                <p key={label} className="mt-0.5 text-[11px] text-muted">
                  {label}: <span className="font-semibold text-fg">{value}</span>
                </p>
              ))}
              {busy && (
                <p className="mt-1.5 text-[11px] text-muted flex items-center gap-1.5">
                  <Loader2 size={11} className="animate-spin" /> Loading the log…
                </p>
              )}
              {!busy && audit && audit.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  {audit.map((row) => (
                    <div key={row.id} className="rounded-xl bg-surface/70 p-2">
                      <p className="text-[10.5px] font-semibold text-fg break-words">{actionLabel(row.action)}</p>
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
        </details>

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
