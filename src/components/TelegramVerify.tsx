import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import {
  startTelegramVerify, verifyCodeStatus, type VerifyStart, type VerifyStatus,
} from '@/lib/transfer';

interface Props {
  /** Seller proves the channel; buyer proves the hand-over. */
  role: 'seller' | 'buyer';
  /** The offer, when one already exists. */
  dealId?: string;
  /** The composer has no offer yet, so it sends the link instead. */
  assetType?: string;
  assetRef?: string;
  /** The saved draft this code belongs to (composer). */
  draftId?: string | null;
  /** Save the composer fields first, so closing the app cannot lose them. */
  ensureDraft?: () => Promise<string | null>;
  /** A saved draft and its code, when the composer is restored. */
  initial?: VerifyStart | null;
  initialStatus?: VerifyStatus['status'];
  /** Called once when the bot confirmed. */
  onVerified: () => void;
  /** The draft was made, so the composer can keep its id. */
  onDraftId?: (id: string | null) => void;
  /** Short line under the button. */
  hint?: string;
  compact?: boolean;
  /** Goes up when the big card button asks for a code. */
  beginSignal?: number;
  /** Hide the component's own start button; the card button starts it. */
  hideTrigger?: boolean;
}

const left = (iso?: string) => {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/**
 * "Verify with Telegram" — a single-use code and a bot message.
 *
 * No Telegram Login Widget: it needs the page origin to be the bot's domain,
 * and the Android app runs on https://localhost. The bot compares the sender's
 * numeric Telegram id with the channel creator instead.
 *
 * The composer saves a server-side draft before the first code. This panel can
 * therefore be rebuilt from `initial` after the app is closed or the page
 * reloads, with the same code and the same status.
 */
export default function TelegramVerify({
  role, dealId, assetType, assetRef, draftId, ensureDraft,
  initial, initialStatus, onVerified, onDraftId, hint, compact, beginSignal, hideTrigger,
}: Props) {
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState<VerifyStart | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<NonNullable<VerifyStatus['status']>>(
    (initialStatus as NonNullable<VerifyStatus['status']>) ?? 'pending',
  );
  const [reason, setReason] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const done = useRef(false);

  const poll = useCallback(async (id: string) => {
    if (!id) return;
    const res = await verifyCodeStatus(id);
    if (res.error) return;
    if (res.status) setStatus(res.status);
    if (res.reason) setReason(res.reason);
    if (res.status === 'used' && !done.current) {
      done.current = true;
      push('Telegram confirmed', 'success');
      onVerified();
    }
    if (res.status === 'failed') setError(res.reason || 'The check did not pass.');
    if (res.status === 'expired') setError('The code expired. Make a new one.');
  }, [onVerified, push]);

  // A saved draft arrives after the first render when the chat restores it.
  useEffect(() => {
    if (initial && !start) {
      setStart(initial);
      setStatus((initialStatus as NonNullable<VerifyStatus['status']>) ?? 'pending');
    }
  }, [initial, initialStatus, start]);

  // One poll loop per live code; stops as soon as it is used or dead.
  // Coming back from Telegram polls at once instead of waiting 3 seconds.
  useEffect(() => {
    if (!start) return;
    if (status === 'used' || status === 'failed' || status === 'expired') return;
    const id = start.id;
    void poll(id);
    const t = window.setInterval(() => {
      setTick((n) => n + 1);
      void poll(id);
    }, 3000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll(id);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [start, status, poll]);

  const begin = async () => {
    setBusy(true);
    setError(null);
    setReason(null);
    done.current = false;
    // The draft must exist before the code, so a reload can always find both.
    let id = draftId ?? null;
    if (!id && ensureDraft) {
      id = await ensureDraft();
      if (!id) { setBusy(false); return; }
    }
    const res = await startTelegramVerify({ role, dealId, assetType, assetRef, draftId: id ?? undefined });
    setBusy(false);
    if ('error' in res) { setError(res.error); return; }
    setStart(res);
    setStatus('pending');
    if (res.draft_id) onDraftId?.(res.draft_id);
    // The tap that asked for the code is the tap that opens the bot.
    openBot(res.deep_link);
  };

  // The big card button is the same tap as the small one: no dead button.
  useEffect(() => {
    if (!beginSignal || start) return;
    void begin();
    // One run per signal value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beginSignal]);

  // One tap: go straight to https://t.me/<bot>?start=CODE.
  // The Android webview has no tabs, so it asks the app to hand the link over.
  // A browser may block a window opened after a request; then the same tab
  // follows the link, and the back button returns to the saved draft.
  const openBot = (url: string) => {
    const native = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor?.isNativePlatform?.();
    if (native) {
      window.open(url, '_system');
      return;
    }
    const win = window.open(url, '_blank');
    if (!win) window.location.href = url;
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      push(`${label} copied`, 'success');
    } catch {
      push('Could not copy. Select the text and copy it.', 'error');
    }
  };

  const expired = start ? new Date(start.expires_at).getTime() <= Date.now() : false;
  void tick;

  if (!start) {
    if (hideTrigger) {
      return (
        <div>
          {error && (
            <p className="mt-1 px-1 text-[10.5px] leading-relaxed text-danger break-words flex items-start gap-1">
              <X size={11} className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
          {hint && !error && <p className="mt-1 px-1 text-[10px] leading-relaxed text-faint">{hint}</p>}
        </div>
      );
    }
    return (
      <div>
        <button
          type="button"
          onClick={begin}
          disabled={busy || !assetRef || assetRef.trim().length < 2}
          className={`w-full ${compact ? 'h-9' : 'h-10'} rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5 active:scale-[0.99] disabled:opacity-50`}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
          {busy ? 'Making a code…' : 'Verify with Telegram'}
        </button>
        {!error && !hint && (
          <p className="mt-1 px-1 text-[10px] leading-relaxed text-faint">
            Opens Telegram with your code. One tap.
          </p>
        )}
        {error && (
          <p className="mt-1 px-1 text-[10.5px] leading-relaxed text-danger break-words flex items-start gap-1">
            <X size={11} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}
        {hint && !error && <p className="mt-1 px-1 text-[10px] leading-relaxed text-faint">{hint}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-surface p-2.5 ring-1 ring-hairline/[0.08]">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
        {status === 'used' ? 'Confirmed' : `Code for ${start.chat_title}`}
      </p>

      {status !== 'used' && (
        <>
          <button
            type="button"
            onClick={() => copy(start.code, 'Code')}
            className="mt-1 w-full flex items-center justify-between gap-2 text-left"
          >
            <span className="font-mono text-[22px] font-extrabold tracking-[0.18em] text-fg">
              {start.code}
            </span>
            <Copy size={13} className="text-muted shrink-0" />
          </button>

          <p className="mt-1 text-[10px] text-muted">
            {expired || status === 'expired'
              ? (role === 'buyer'
                ? 'This code is closed. Make a new one.'
                : 'This code expired. Make a new one — your draft is saved.')
              : role === 'buyer'
                ? 'Stays open while the deal is open · try the check again anytime'
                : `Expires in ${left(start.expires_at)} · one use only`}
          </p>

          <button
            type="button"
            onClick={() => openBot(start.deep_link)}
            className="mt-2 h-9 w-full rounded-lg bg-solid text-onbrand text-[11.5px] font-bold flex items-center justify-center gap-1.5"
          >
            <ExternalLink size={12} /> Open @{start.bot_username}
          </button>
          <button
            type="button"
            onClick={() => copy(start.manual_command, 'Command')}
            className="mt-1 w-full text-left text-[10px] leading-relaxed text-faint flex items-start gap-1"
          >
            <Copy size={10} className="shrink-0 mt-0.5 text-muted" />
            <span>
              No Telegram app? Send <span className="font-mono text-muted">{start.manual_command}</span> to
              @{start.bot_username}, or copy the command.
            </span>
          </button>

          {status === 'opened' && (
            <p className="mt-1 text-[10.5px] font-bold text-accent flex items-center gap-1">
              <Loader2 size={10} className="animate-spin" />
              {role === 'buyer' ? ' Waiting for the bot to see you in the channel…' : ' Waiting for Confirm in Telegram…'}
            </p>
          )}
          {status === 'pending' && (
            <p className="mt-1 text-[10.5px] text-muted">Waiting for you to open the bot…</p>
          )}
        </>
      )}

      {status === 'used' && (
        <p className="mt-1 text-[11px] font-bold text-accent flex items-center gap-1">
          <Check size={12} /> Telegram confirmed
          {reason ? <span className="font-medium text-muted"> · {reason}</span> : null}
        </p>
      )}

      {status === 'failed' && !error && (
        <p className="mt-1 text-[10.5px] leading-relaxed text-danger break-words">
          The check did not pass. Your draft is saved. Make a new code and try again.
        </p>
      )}

      {error && (
        <p className="mt-1 text-[10.5px] leading-relaxed text-danger break-words flex items-start gap-1">
          <X size={11} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void poll(start.id)}
          className="text-[10.5px] font-bold text-accent"
        >
          Check now
        </button>
        <button
          type="button"
          onClick={begin}
          disabled={busy}
          className="ml-auto text-[10.5px] font-bold text-muted"
        >
          {status === 'used' || status === 'pending' || status === 'opened' ? 'New code' : 'Get a new code'}
        </button>
      </div>
    </div>
  );
}
