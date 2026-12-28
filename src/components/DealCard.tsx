import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, Clock, Copy, Check, AlertTriangle, Loader2 } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { timeLeft, type StepModel } from '@/lib/dealStep';

/**
 * The deal card: a channel photo and name, the price, one clear status, ONE
 * current step and ONE big action. Everything technical (ids, rules, log)
 * sits under "Details". No money rules live here: the server keeps them.
 */
export interface DealCardProps {
  title: string;
  amount: string;
  statusLabel: string;
  step: StepModel;
  /** The channel photo and name shown at the top of every card. */
  channel?: { name: string; photo?: string | null } | null;
  busy?: boolean;
  compact?: boolean;
  /** A completed deal: green text and a light green accent. */
  complete?: boolean;
  onAction?: () => void;
  /** Re-check whether the bot is an admin of this deal's channel. */
  onCheck?: () => void;
  /** Open the short details popup (compact cards). */
  onOpen?: () => void;
  /** Extra controls for the step, for example the Telegram code box. */
  extra?: ReactNode;
  /** Small text actions under the big button. */
  secondary?: ReactNode;
  /** Content of the collapsed "Details" block. */
  details?: ReactNode;
}

const CTA =
  'w-full h-12 rounded-2xl text-[15px] font-bold flex items-center justify-center gap-2 '
  + 'active:scale-[0.99] transition disabled:opacity-50 bg-solid text-onbrand shadow-float';

export default function DealCard({
  title, amount, statusLabel, step, channel, busy, compact, complete,
  onAction, onCheck, onOpen, extra, secondary, details,
}: DealCardProps) {
  const { push } = useToast();
  const [now, setNow] = useState(() => Date.now());

  // A live countdown, so "23h 59m left" never goes stale on screen.
  useEffect(() => {
    if (!step.deadline) return;
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [step.deadline]);

  const [tapped, setTapped] = useState(false);
  const gate = step.gate ?? null;
  const gateKey = gate ? `accepted:${gate.dealId}` : '';
  const accepted = !!gate && (tapped || localStorage.getItem(gateKey) === '1');
  const accept = () => { localStorage.setItem(gateKey, '1'); setTapped(true); };

  const name = channel?.name || title;
  const photo = channel?.photo ?? null;
  const badge = complete
    ? 'Deal complete ✓'
    : statusLabel;

  const avatar = photo ? (
    <img src={photo} alt="" className="w-11 h-11 rounded-full object-cover ring-1 ring-hairline/[0.08] shrink-0" />
  ) : (
    <div className="w-11 h-11 rounded-full bg-accent/12 text-accent flex items-center justify-center text-[15px] font-extrabold shrink-0">
      {name.slice(0, 1).toUpperCase()}
    </div>
  );

  const statusPill = (
    <span className={`mt-0.5 inline-flex max-w-full truncate rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
      complete
        ? 'bg-accent/12 text-accent'
        : step.tone === 'danger'
          ? 'bg-danger/[var(--status-tint)] text-danger'
          : step.tone === 'good'
            ? 'bg-accent/12 text-accent'
            : 'bg-surface2 text-muted'
    }`}>
      {badge}
    </span>
  );

  if (compact) {
    return (
      <div className="mt-2 px-3">
        <button
          type="button"
          onClick={onOpen}
          className={`max-w-3xl mx-auto w-full rounded-[20px] px-3 py-2.5 flex items-center gap-3 text-left ring-1 shadow-soft active:scale-[0.99] transition ${
            complete ? 'bg-accent/[0.06] ring-accent/25' : 'bg-surface ring-hairline/[0.08]'
          }`}
        >
          {avatar}
          <div className="min-w-0 flex-1">
            <p className={`text-[13px] font-bold truncate ${complete ? 'text-accent' : 'text-fg'}`}>{name}</p>
            {statusPill}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`text-[13px] font-extrabold tabular-nums ${complete ? 'text-accent' : 'text-fg'}`}>{amount}</span>
            <ChevronDown size={13} className="-rotate-90 text-muted" />
          </div>
        </button>
      </div>
    );
  }

  const left = timeLeft(step.deadline, now);
  const buyer = step.buyer ?? null;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      push('Username copied', 'success');
    } catch {
      push('Copy failed. Select the name and copy it.', 'error');
    }
  };

  const action = step.action ?? null;
  const isLink = action?.kind === 'link' || (action?.kind === 'telegram' && !!action.href);

  return (
    <div className="mt-2 px-3">
      <div className={`max-w-3xl mx-auto rounded-[22px] bg-surface backdrop-blur ring-1 p-4 shadow-soft sheet-in ${
        step.tone === 'danger' ? 'ring-danger/30' : 'ring-hairline/[0.08]'
      }`}>
        {/* ---------- channel and price ---------- */}
        <div className="flex items-center gap-3">
          {avatar}
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold tracking-tight text-fg truncate">{name}</p>
            {statusPill}
          </div>
          <p className="text-[17px] font-extrabold text-fg tabular-nums leading-none shrink-0">{amount}</p>
        </div>

        <div className="my-3.5 h-px bg-hairline/[0.07]" />

        {gate && accepted && (
          <>
            <p className="text-[13px] font-bold text-accent">✓ Offer accepted</p>
            <p className="mt-1 text-[16.5px] font-extrabold text-fg">{step.heading}</p>
            {step.action?.kind === 'telegram' ? (
              <button type="button" onClick={onAction} disabled={!!busy} className={`${CTA} mt-3`}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                Verify ownership
              </button>
            ) : (
              <>
                <a href={gate.adminHref} target="_blank" rel="noreferrer" className={`${CTA} mt-3`}>Add bot as admin</a>
                <button type="button" onClick={onCheck} disabled={!!busy} className="mt-2 w-full h-12 rounded-2xl bg-surface2 text-fg font-bold disabled:opacity-50">
                  {busy ? 'Checking…' : 'Check'}
                </button>
              </>
            )}
          </>
        )}

        {gate && !accepted && (
          <button type="button" onClick={() => { accept(); onAction?.(); }} className={CTA}>Accept offer</button>
        )}

        {!gate && (
          <>
            <p className="text-[16.5px] font-extrabold tracking-tight text-fg leading-snug flex items-start gap-2">
              {step.done && <Check size={16} strokeWidth={3.5} className="mt-0.5 text-accent shrink-0" />}
              <span className="min-w-0">{step.heading}</span>
            </p>
            {step.body && <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{step.body}</p>}
          </>
        )}

        {/* The buyer account, big, for the seller. */}
        {buyer && (
          <div className="mt-3 rounded-2xl bg-surface2/70 ring-1 ring-hairline/[0.06] p-3 flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-accent/12 text-accent flex items-center justify-center text-[17px] font-extrabold shrink-0">
              {buyer.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-extrabold text-fg truncate">{buyer.name}</p>
              {buyer.username && (
                <p className="text-[12.5px] font-semibold text-muted truncate">{buyer.username}</p>
              )}
            </div>
            {buyer.username && (
              <button
                type="button"
                onClick={() => void copy(buyer.username as string)}
                className="shrink-0 h-9 px-3 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center gap-1.5 active:scale-95"
              >
                <Copy size={12} /> Copy username
              </button>
            )}
          </div>
        )}

        {/* ---------- ONE big action ---------- */}
        {isLink && action && (
          <a
            href={action.href ?? '#'}
            target="_blank"
            rel="noreferrer"
            className={`${CTA} mt-3`}
          >
            {action.label}
          </a>
        )}
        {!gate && !isLink && action && action.kind !== 'none' && (
          <button
            type="button"
            onClick={onAction}
            disabled={!!busy}
            className={`${CTA} mt-3`}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : null}
            {action.label}
          </button>
        )}

        {extra && (!gate || accepted) && <div className="mt-2.5">{extra}</div>}

        {/* ---------- the taps, in order ---------- */}
        {step.numbers && step.numbers.length > 0 && (
          <ol className="mt-3.5 space-y-1.5">
            {step.numbers.map((line, i) => (
              <li key={line} className="flex items-start gap-2 text-[12px] leading-relaxed text-fg">
                <span className="mt-0.5 w-4 h-4 rounded-full bg-surface2 text-muted text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="min-w-0">{line}</span>
              </li>
            ))}
          </ol>
        )}

        {/* ---------- countdown ---------- */}
        {left && (
          <p className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold ${
            left === 'Time is up'
              ? 'bg-danger/[var(--status-tint)] text-danger'
              : 'bg-surface2 text-muted'
          }`}>
            <Clock size={11} /> {left}
          </p>
        )}

        {/* ---------- one warning line ---------- */}
        {step.warning && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-bold text-danger">
            <AlertTriangle size={12} className="shrink-0" /> {step.warning}
          </p>
        )}

        {secondary && <div className="mt-3">{secondary}</div>}

        {/* ---------- everything technical, folded away ---------- */}
        {details && (
          <details className="group mt-3 border-t border-hairline/[0.07] pt-2">
            <summary className="list-none cursor-pointer flex items-center gap-1 text-[12px] font-bold text-muted py-1 [&::-webkit-details-marker]:hidden">
              <ChevronDown size={13} className="transition group-open:rotate-180" /> Details
            </summary>
            <div className="pt-1.5">{details}</div>
          </details>
        )}
      </div>
    </div>
  );
}
