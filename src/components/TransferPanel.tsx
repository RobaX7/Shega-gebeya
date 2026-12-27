import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck, ShieldAlert, Loader2, Check, X, Link2, RefreshCw, Copy, Clock, History,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  assetOption, METHOD_HELP, STATUS_COPY, deadlineText, domainChallenge,
  loadIdentities, runTransferCheck, linkOauthIdentity, releaseVerifiedTransfer,
  loadChatInfo, type ChatInfo, type TransferRow, type IdentityLink,
} from '@/lib/transfer';
import TelegramVerify from '@/components/TelegramVerify';

interface Props {
  dealId: string;
  transfer: TransferRow;
  /** The deal row's status: pending means the buyer has not paid yet. */
  dealStatus?: string;
  me: string;
  onChanged: () => void;
  onDispute: (() => void) | null;
  canDispute: boolean;
}

interface AuditRow {
  id: number;
  action: string;
  detail: { reason?: string; note?: string } | null;
  created_at: string;
}

const PROVIDERS: Array<{ key: 'telegram' | 'discord' | 'github' | 'google'; label: string }> = [
  { key: 'telegram', label: 'Telegram' },
  { key: 'discord', label: 'Discord' },
  { key: 'github', label: 'GitHub' },
  { key: 'google', label: 'Google' },
];

export default function TransferPanel({ dealId, transfer, dealStatus, me, onChanged, onDispute, canDispute }: Props) {
  const { push } = useToast();
  const { user } = useAuth();
  const [triedOauth, setTriedOauth] = useState<string[]>([]);
  const asset = assetOption(transfer.asset_type);
  const [links, setLinks] = useState<Record<string, IdentityLink>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(transfer.last_check?.reason ?? null);
  const [needsToken, setNeedsToken] = useState(false);
  const [token, setToken] = useState('');
  const [showLog, setShowLog] = useState(false);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [chat, setChat] = useState<ChatInfo | null>(null);

  const isSeller = me === transfer.seller_user;
  const isBuyer = me === transfer.buyer_user;
  const ownershipDone = !!transfer.ownership_verified_at;
  const stage = ownershipDone ? 'transfer' : 'ownership';
  const isTelegram =
    transfer.method === 'telegram_channel' || transfer.method === 'telegram_group';
  const prePay = dealStatus === 'pending';
  const buyerLocked = !!transfer.buyer_locked_at && !!transfer.buyer_telegram_id;
  const buyerLabel = [
    transfer.buyer_tg_name,
    transfer.buyer_tg_username ? `@${transfer.buyer_tg_username}` : null,
  ].filter(Boolean).join(' · ');

  const refreshLinks = useCallback(async () => {
    setLinks(await loadIdentities(me));
  }, [me]);

  useEffect(() => { void refreshLinks(); }, [refreshLinks]);

  // Channel name, photo, open link and live membership. The photo URL is a
  // server proxy, so the bot token is never in the page.
  const tgChannel =
    transfer.method === 'telegram_channel' || transfer.method === 'telegram_group';
  useEffect(() => {
    if (!tgChannel) return;
    let alive = true;
    void loadChatInfo(dealId).then((info) => { if (alive) setChat(info); });
    return () => { alive = false; };
  }, [dealId, tgChannel, transfer.status, transfer.buyer_locked_at]);

  // An OAuth identity that is already attached to the account only needs one
  // server call to become a transfer identity. Only providers this account
  // really signed in with are sent, so no failed calls pile up.
  useEffect(() => {
    let alive = true;
    const attached = new Set((user?.identities ?? []).map((i) => i.provider));
    (async () => {
      for (const provider of ['discord', 'github', 'google'] as const) {
        if (!attached.has(provider) || triedOauth.includes(provider)) continue;
        setTriedOauth((old) => [...old, provider]);
        await linkOauthIdentity(provider);
        if (!alive) return;
      }
      if (alive) await refreshLinks();
    })();
    return () => { alive = false; };
  }, [refreshLinks, triedOauth, user?.identities]);

  const check = async () => {
    setBusy('check');
    setReason(null);
    const res = await runTransferCheck(dealId, needsToken ? token.trim() : undefined);
    setBusy(null);
    if (res?.error) { setReason(res.error); return; }
    if (res?.needs_token) { setNeedsToken(true); setReason(res.reason ?? null); return; }
    setReason(res?.reason ?? null);
    setNeedsToken(false);
    setToken('');
    if (res?.manual) push('Sent to MelaSeek support for review', 'success');
    else if (res?.passed) push('Check passed', 'success');
    else push('The check did not pass yet', 'error');
    await onChanged();
  };

  // The live owner check runs on the server: the bot webhook and the 15 second
  // watcher. Refresh the card so a new status shows without a manual reload.
  useEffect(() => {
    const waiting =
      isTelegram &&
      (dealStatus === 'paid' || dealStatus === 'delivered') &&
      ['transfer_pending', 'ownership_verified', 'review_window'].includes(transfer.status);
    if (!waiting) return;
    const timer = window.setInterval(() => { void onChanged(); }, 10000);
    return () => window.clearInterval(timer);
  }, [isTelegram, dealStatus, transfer.status, onChanged]);

  const ackRisk = async () => {
    setBusy('ack');
    const { data } = await supabase.rpc('ack_transfer_risk', { p_deal: dealId });
    setBusy(null);
    const res = data as { error?: string; success?: boolean } | null;
    if (res?.error) { push(res.error, 'error'); return; }
    push('Warning accepted', 'success');
    await onChanged();
  };

  const loadLog = async () => {
    const { data } = await supabase
      .from('transfer_audit')
      .select('id,action,detail,created_at')
      .eq('deal_id', dealId)
      .order('created_at', { ascending: false })
      .limit(30);
    setLog((data as AuditRow[]) ?? []);
    setShowLog(true);
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    push('Copied', 'success');
  };

  const myAck = isSeller ? transfer.risk_ack_seller : isBuyer ? transfer.risk_ack_buyer : true;
  const statusText = STATUS_COPY[transfer.status] ?? transfer.status;
  const deadline =
    transfer.status === 'review_window' ? transfer.review_deadline
      : transfer.status === 'transfer_pending' ? transfer.transfer_deadline
        : ownershipDone ? null : transfer.ownership_deadline;

  const needsIdentity =
    transfer.method === 'telegram_channel' || transfer.method === 'telegram_group' ? 'telegram'
      : transfer.method === 'telegram_bot' ? null
        : transfer.method === 'discord' ? 'discord'
          : transfer.method === 'github' ? 'github'
            : transfer.method === 'youtube' ? 'google'
              : null;

  const canCheck =
    (stage === 'ownership' && isSeller) ||
    (stage === 'transfer' && isBuyer && !prePay);
  const showTelegramVerify = isTelegram && (
    (isBuyer && prePay && !buyerLocked) || (isSeller && !ownershipDone)
  );

  return (
    <div className="mt-3 rounded-2xl bg-surface2/70 ring-1 ring-hairline/[0.06] p-3">
      <div className="flex items-start gap-2">
        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
          transfer.risk === 'high' ? 'bg-danger/[var(--status-tint)] text-danger' : 'bg-accent/12 text-accent'
        }`}>
          {transfer.risk === 'high' ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-bold text-fg truncate">
            {transfer.asset_type === 'other' ? (transfer.asset_label || 'Custom asset') : asset.label}
          </p>
          <p className="text-[11px] text-muted truncate">{transfer.asset_ref}</p>
        </div>
        {transfer.risk === 'high' && (
          <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-wide text-danger bg-danger/[var(--status-tint)] px-1.5 py-0.5 rounded-md">
            High risk
          </span>
        )}
      </div>

      <p className="mt-2 text-[11.5px] font-bold text-accent">{statusText}</p>
      {deadline && (
        <p className="mt-0.5 text-[10.5px] text-muted flex items-center gap-1">
          <Clock size={10} /> {deadlineText(deadline)}
        </p>
      )}
      <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{METHOD_HELP[transfer.method]}</p>

      {isTelegram && chat?.title && (
        <div className="mt-2 rounded-xl bg-surface p-2.5 ring-1 ring-hairline/[0.06]">
          <div className="flex items-center gap-2.5">
            {chat.photo_url ? (
              <img
                src={chat.photo_url}
                alt={chat.title}
                loading="lazy"
                className="w-11 h-11 rounded-full object-cover shrink-0 bg-surface2"
              />
            ) : (
              <div className="w-11 h-11 rounded-full shrink-0 bg-surface2 text-muted flex items-center justify-center text-[13px] font-bold">
                {chat.title.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold text-fg truncate">{chat.title}</p>
              <p className="text-[10.5px] text-muted truncate">
                {transfer.method === 'telegram_group' ? 'Telegram group' : 'Telegram channel'}
              </p>
            </div>
            {chat.joined && (
              <span className="shrink-0 text-[10.5px] font-bold text-accent flex items-center gap-1">
                <Check size={11} strokeWidth={3} /> Joined ✓
              </span>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            {chat.link && (
              <a
                href={chat.link}
                target="_blank"
                rel="noreferrer"
                className="flex-1 h-9 rounded-xl bg-surface2 text-fg text-[11.5px] font-bold flex items-center justify-center gap-1.5"
              >
                Open in Telegram
              </a>
            )}
            {isBuyer && prePay && !buyerLocked && chat.link && (
              <a
                href={chat.link}
                target="_blank"
                rel="noreferrer"
                className="flex-1 h-9 rounded-xl bg-solid text-onbrand text-[11.5px] font-bold flex items-center justify-center gap-1.5"
              >
                Join
              </a>
            )}
          </div>
          {isBuyer && prePay && !buyerLocked && (
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-accent font-semibold">
              Join the channel, then press Verify with Telegram. MelaSeek locks your Telegram account by itself.
            </p>
          )}
        </div>
      )}

      {transfer.risk === 'high' && (
        <div className="mt-2 rounded-xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] p-2.5">
          <p className="text-[10.5px] leading-relaxed text-danger font-semibold">
            TikTok, Instagram and game accounts break the rules of those platforms. The account can be banned and the money cannot come back. The review window is longer for these.
          </p>
          {!myAck && (
            <button
              onClick={ackRisk}
              disabled={busy === 'ack'}
              className="mt-2 h-9 px-3 rounded-xl bg-danger-solid text-onink text-[11.5px] font-bold"
            >
              {busy === 'ack' ? <Loader2 size={13} className="animate-spin" /> : 'I understand the risk'}
            </button>
          )}
        </div>
      )}

      {reason && (
        <p className="mt-2 text-[11px] leading-relaxed text-muted break-words">{reason}</p>
      )}

      {isTelegram && buyerLocked && (
        <div className="mt-2 rounded-xl bg-surface p-2.5 ring-1 ring-hairline/[0.06]">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Locked buyer account</p>
          <p className="mt-0.5 text-[11.5px] font-bold text-fg break-words">
            {buyerLabel || 'Telegram account'}
          </p>
          <p className="text-[10.5px] text-muted break-words">
            Telegram id {transfer.buyer_telegram_id} · this cannot be changed
          </p>
          {isSeller && (
            <p className="mt-1 text-[10.5px] leading-relaxed text-accent font-semibold">
              Transfer {transfer.asset_ref} to this exact account. Keep @MelaSeek_verify_bot as an admin.
            </p>
          )}
        </div>
      )}

      {isTelegram && buyerLocked && (dealStatus === 'paid' || dealStatus === 'delivered') && (
        <p className="mt-2 text-[10.5px] leading-relaxed text-danger font-semibold">
          If the MelaSeek bot is removed, the money freezes for support review. It is never paid or refunded automatically.
        </p>
      )}

      {(showTelegramVerify || (needsIdentity && needsIdentity !== 'telegram' && !links[needsIdentity])) && (
        <div className="mt-2">
          {needsIdentity === 'telegram' ? (
            <TelegramVerify
              role={isSeller ? 'seller' : 'buyer'}
              dealId={dealId}
              assetType={transfer.asset_type}
              assetRef={transfer.asset_ref}
              onVerified={async () => { await refreshLinks(); await onChanged(); }}
              hint={isSeller
                ? 'MelaSeek sends you a code. The bot compares your Telegram id with the channel creator.'
                : 'Join the channel first. MelaSeek checks your membership with getChatMember and locks this Telegram id to the deal.'}
            />
          ) : (
            <button
              onClick={async () => {
                const provider = needsIdentity === 'google' ? 'google' : needsIdentity === 'github' ? 'github' : 'discord';
                const auth = supabase.auth as unknown as {
                  linkIdentity?: (args: { provider: string; options?: { redirectTo?: string } }) => Promise<{ error?: { message: string } | null }>;
                };
                if (!auth.linkIdentity) { push('Linking is not available on this build', 'error'); return; }
                const { error } = await auth.linkIdentity({
                  provider,
                  options: { redirectTo: window.location.href },
                });
                if (error) push(error.message, 'error');
              }}
              className="h-9 px-3 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center gap-1.5"
            >
              <Link2 size={13} /> Link {PROVIDERS.find((p) => p.key === needsIdentity)?.label}
            </button>
          )}
        </div>
      )}

      {transfer.method === 'domain' && stage === 'transfer' && (
        <div className="mt-2 rounded-xl bg-surface p-2.5">
          <p className="text-[10px] font-bold text-muted uppercase tracking-wide">Your DNS TXT record</p>
          <button
            onClick={() => copy(domainChallenge(transfer.deal_id))}
            className="mt-1 w-full text-left text-[11px] font-mono text-fg break-all flex items-start gap-1.5"
          >
            <Copy size={12} className="shrink-0 mt-0.5 text-muted" />
            _melaseek-challenge.{transfer.asset_ref.replace(/^https?:\/\//i, '').replace(/\/.*$/, '')} = {domainChallenge(transfer.deal_id)}
          </button>
        </div>
      )}

      {needsToken && (
        <div className="mt-2">
          <input
            value={token}
            onChange={(e) => setToken(e.target.value.trim())}
            placeholder="Paste the bot token from BotFather"
            autoComplete="off"
            className="w-full h-10 px-3 rounded-xl bg-surface text-fg text-[12px] ring-1 ring-hairline/[0.08] outline-none focus:ring-accent/40"
          />
          <p className="mt-1 text-[10px] text-faint">
            Send the token only. Never send a password or a 2FA code. MelaSeek stores the token encrypted.
          </p>
        </div>
      )}

      {canCheck && (
        <button
          onClick={check}
          disabled={busy === 'check' || (needsToken && !token.trim())}
          className="mt-2.5 w-full h-10 rounded-xl bg-solid text-onbrand text-[12.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {busy === 'check' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={13} />}
          {stage === 'ownership' ? 'Verify ownership' : 'Check the transfer'}
        </button>
      )}

      {isBuyer && ['review_window', 'release_due'].includes(transfer.status) && (
        <button
          onClick={async () => {
            setBusy('release');
            const res = await releaseVerifiedTransfer(dealId);
            setBusy(null);
            if (res?.error) { push(res.error, 'error'); setReason(res.error); return; }
            push(res?.message ?? 'Funds released', 'success');
            await onChanged();
          }}
          disabled={busy === 'release'}
          className="mt-2.5 w-full h-10 rounded-xl bg-solid text-onbrand text-[12.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {busy === 'release' ? <Loader2 size={14} className="animate-spin" /> : <Check size={13} />}
          {transfer.status === 'release_due' ? 'Check and release' : 'Check and release now'}
        </button>
      )}

      {!canCheck && !ownershipDone && isBuyer && (
        <p className="mt-2 text-[10.5px] text-muted">
          The seller must prove ownership before you can pay. Money is not taken yet.
        </p>
      )}
      {ownershipDone && stage === 'transfer' && isSeller && (
        <p className="mt-2 text-[10.5px] text-muted">
          Transfer the channel to the locked buyer. As the new owner, the buyer removes your admin rights whenever they want. The check starts by itself.
        </p>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <button
          onClick={showLog ? () => setShowLog(false) : loadLog}
          className="text-[10.5px] font-bold text-muted flex items-center gap-1"
        >
          <History size={11} /> {showLog ? 'Hide log' : 'Audit log'}
        </button>
        {canDispute && onDispute && (
          <button
            onClick={onDispute}
            className="ml-auto text-[10.5px] font-bold text-danger flex items-center gap-1"
          >
            <X size={11} /> Dispute
          </button>
        )}
      </div>

      {showLog && (
        <div className="mt-2 space-y-1">
          {log.length === 0 && <p className="text-[10.5px] text-faint">No entries yet.</p>}
          {log.map((row) => (
            <div key={row.id} className="flex items-start gap-2 text-[10px]">
              <Check size={10} className="text-accent shrink-0 mt-1" />
              <div className="min-w-0">
                <p className="font-semibold text-fg break-words">{row.action.replace('status:', 'Now: ').replace(/_/g, ' ')}</p>
                {row.detail?.reason && <p className="text-muted break-words">{row.detail.reason}</p>}
                {row.detail?.note && <p className="text-muted break-words">{row.detail.note}</p>}
                <p className="text-faint">{new Date(row.created_at).toLocaleString()}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function isTradeParticipantNeedTelegram(transfer: TransferRow) {
  return transfer.method === 'telegram_channel' || transfer.method === 'telegram_group';
}
