import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Delete, Fingerprint, ShieldCheck, Lock, Loader2, AlertCircle, KeyRound
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  isFingerprintAvailable,
  hasFingerprintEnrolled,
  enrollFingerprint,
  verifyFingerprint,
  markUnlocked,
  forgetFingerprint
} from '@/lib/adminLock';

const PIN_LEN = 6;

type Phase = 'loading' | 'setup' | 'confirm' | 'unlock';
type UnlockMode = 'fingerprint' | 'pin';

export default function AdminLock() {
  const { user, profile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const location = useLocation();
  // Come back to the page that sent us here (an order tapped in the chat opens
  // /admin/lookup?q=…), not always to the dashboard.
  const afterUnlock = () =>
    nav(((location.state as { from?: string } | null)?.from) || '/admin', { replace: true });

  const [phase, setPhase] = useState<Phase>('loading');
  const [unlockMode, setUnlockMode] = useState<UnlockMode>('pin');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fpBusy, setFpBusy] = useState(false);

  const [fpAvailable, setFpAvailable] = useState(false);
  const [fpEnrolled, setFpEnrolled] = useState(false);

  const firstPinRef = useRef<string>('');
  const completedRef = useRef<boolean>(false);
  const fpAutoTried = useRef<boolean>(false);

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase.rpc('has_admin_pin');
      const hp = !!data;
      const fpAvail = await isFingerprintAvailable();
      const fpEnr = hasFingerprintEnrolled(user.id);
      setFpAvailable(fpAvail);
      setFpEnrolled(fpEnr);
      if (!hp) {
        setPhase('setup');
        setUnlockMode('pin');
      } else {
        setPhase('unlock');
        setUnlockMode(fpEnr ? 'fingerprint' : 'pin');
      }
    })();
  }, [user]);

  useEffect(() => {
    if (phase !== 'unlock') return;
    if (unlockMode !== 'fingerprint') return;
    if (!fpEnrolled) return;
    if (fpAutoTried.current) return;
    fpAutoTried.current = true;
    const t = setTimeout(() => { doFingerprintUnlock(); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, unlockMode, fpEnrolled]);

  useEffect(() => {
    if (phase === 'loading') return;
    if (busy) return;
    if (completedRef.current) return;
    if (pin.length !== PIN_LEN) return;
    completedRef.current = true;
    handleComplete(pin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const resetPinEntry = () => {
    setPin('');
    completedRef.current = false;
  };

  const handleComplete = async (entered: string) => {
    setError(null);
    if (phase === 'setup') {
      firstPinRef.current = entered;
      resetPinEntry();
      setPhase('confirm');
      return;
    }
    if (phase === 'confirm') {
      if (entered !== firstPinRef.current) {
        firstPinRef.current = '';
        resetPinEntry();
        setError('PINs do not match. Start over.');
        setPhase('setup');
        return;
      }
      await commitPin(entered);
      return;
    }
    if (phase === 'unlock') {
      await tryPinUnlock(entered);
      return;
    }
  };

  const tryPinUnlock = async (entered: string) => {
    if (!user) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('verify_admin_pin', { p_pin: entered });
    setBusy(false);
    if (error) { setError(error.message); resetPinEntry(); return; }
    if (!data) { setError('Wrong PIN'); resetPinEntry(); return; }
    markUnlocked(user.id);
    push('Welcome, admin', 'success');
    afterUnlock();
  };

  // No confirm() dialog here — avoids Android visibility race
  const commitPin = async (finalPin: string) => {
    if (!user) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_admin_pin', { p_pin: finalPin });
    setBusy(false);
    if (error) {
      setError(error.message);
      resetPinEntry();
      setPhase('setup');
      firstPinRef.current = '';
      return;
    }
    markUnlocked(user.id);
    push('PIN set', 'success');
    afterUnlock();
  };

  const doFingerprintUnlock = async () => {
    if (!user) return;
    setError(null);
    setFpBusy(true);
    const ok = await verifyFingerprint(user.id);
    setFpBusy(false);
    if (ok) {
      markUnlocked(user.id);
      push('Unlocked', 'success');
      afterUnlock();
    } else {
      setError('Fingerprint failed. Use PIN.');
      setUnlockMode('pin');
    }
  };

  const enrollNow = async () => {
    if (!user) return;
    const ok = await enrollFingerprint(
      user.id,
      profile?.full_name || profile?.email || 'Admin'
    );
    if (ok) {
      setFpEnrolled(true);
      push('Fingerprint enabled', 'success');
      setUnlockMode('fingerprint');
    } else {
      push('Could not enroll fingerprint', 'error');
    }
  };

  const disableFingerprint = () => {
    if (!user) return;
    forgetFingerprint(user.id);
    setFpEnrolled(false);
    setUnlockMode('pin');
    push('Fingerprint disabled', 'success');
  };

  const onDigit = (d: string) => {
    if (busy) return;
    if (completedRef.current) return;
    setError(null);
    setPin((p) => (p + d).slice(0, PIN_LEN));
  };

  const onBack = () => {
    if (busy) return;
    setPin((p) => p.slice(0, -1));
  };

  const title =
    phase === 'setup' ? 'Create admin PIN'
    : phase === 'confirm' ? 'Confirm your PIN'
    : phase === 'unlock' ? 'Admin panel is locked'
    : 'Loading…';

  const subtitle =
    phase === 'setup' ? `Choose a ${PIN_LEN}-digit PIN to protect the admin panel.`
    : phase === 'confirm' ? 'Enter the same PIN again to confirm.'
    : phase === 'unlock' ? (
        unlockMode === 'fingerprint' && fpEnrolled
          ? 'Unlock with your fingerprint.'
          : 'Only the admin can unlock this panel.'
      )
    : '';

  const showKeypad =
    phase === 'setup' ||
    phase === 'confirm' ||
    (phase === 'unlock' && (unlockMode === 'pin' || !fpEnrolled));

  return (
    <div className="min-h-screen bg-cream-100 flex flex-col safe-top">
      <div className="px-5 pt-6 pb-4 flex items-center justify-between">
        <button onClick={() => nav('/')} className="text-[13px] font-semibold text-ink-500 active:opacity-70">Cancel</button>
        <div className="flex items-center gap-1.5 text-brand-700">
          <ShieldCheck size={14} />
          <span className="text-[11px] font-bold uppercase tracking-wide">Admin</span>
        </div>
        <div className="w-12" />
      </div>

      <div className="px-6 pt-2 pb-6 flex flex-col items-center">
        <div className="w-16 h-16 rounded-3xl bg-brand-500 flex items-center justify-center shadow-float">
          <Lock size={26} className="text-white" strokeWidth={2.2} />
        </div>
        <h1 className="mt-4 text-[20px] font-bold tracking-tight text-center">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-[12px] text-ink-500 text-center max-w-[260px]">{subtitle}</p>
        )}
      </div>

      {phase === 'unlock' && fpEnrolled && unlockMode === 'fingerprint' && (
        <div className="flex flex-col items-center pt-4 pb-8">
          <button
            disabled={fpBusy}
            onClick={doFingerprintUnlock}
            className="w-24 h-24 rounded-full bg-white shadow-float flex items-center justify-center active:scale-95 transition disabled:opacity-60"
          >
            {fpBusy ? (
              <Loader2 size={36} className="text-brand-600 animate-spin" />
            ) : (
              <Fingerprint size={44} className="text-brand-600" strokeWidth={1.6} />
            )}
          </button>
          <span className="text-[11px] font-semibold text-ink-500 uppercase tracking-widest mt-3">
            {fpBusy ? 'Verifying…' : 'Tap to scan'}
          </span>
          <button
            onClick={() => { setUnlockMode('pin'); setError(null); }}
            className="mt-6 text-[12px] font-semibold text-brand-700 active:opacity-70 flex items-center gap-1.5"
          >
            <KeyRound size={12} /> Use PIN instead
          </button>
          <button onClick={disableFingerprint} className="mt-3 text-[10px] font-medium text-ink-400 underline">
            Disable fingerprint
          </button>
        </div>
      )}

      {showKeypad && (phase as string) !== 'loading' && (
        <>
          <div className="flex items-center justify-center gap-3 pb-4">
            {Array.from({ length: PIN_LEN }).map((_, i) => (
              <div
                key={i}
                className={`w-3.5 h-3.5 rounded-full transition-all ${
                  i < pin.length ? 'bg-brand-500 scale-110' : 'bg-ink-900/10'
                }`}
              />
            ))}
          </div>

          {error && (
            <div className="mx-6 mb-3 flex items-center justify-center gap-1.5 text-red-600 text-[12px] font-medium">
              <AlertCircle size={12} /> {error}
            </div>
          )}

          {phase === 'unlock' && fpEnrolled && (
            <div className="flex justify-center mb-4">
              <button
                onClick={() => { setUnlockMode('fingerprint'); setError(null); fpAutoTried.current = false; }}
                className="h-9 px-4 rounded-full bg-white shadow-soft flex items-center gap-2 text-[12px] font-semibold text-brand-700 active:scale-95 transition"
              >
                <Fingerprint size={14} /> Use fingerprint
              </button>
            </div>
          )}

          {phase === 'unlock' && !fpEnrolled && fpAvailable && (
            <div className="flex justify-center mb-4">
              <button
                onClick={enrollNow}
                className="h-9 px-4 rounded-full bg-white shadow-soft flex items-center gap-2 text-[12px] font-semibold text-brand-700 active:scale-95 transition"
              >
                <Fingerprint size={14} /> Enable fingerprint
              </button>
            </div>
          )}
        </>
      )}

      {showKeypad && (phase as string) !== 'loading' && (
        <div className="mt-auto pb-8 px-6">
          <div className="grid grid-cols-3 gap-3 max-w-[300px] mx-auto">
            {['1','2','3','4','5','6','7','8','9'].map((d) => (
              <button
                key={d}
                disabled={busy}
                onClick={() => onDigit(d)}
                className="h-16 rounded-2xl bg-white text-[22px] font-semibold text-ink-900 shadow-soft active:scale-95 active:bg-cream-50 transition disabled:opacity-50"
              >
                {d}
              </button>
            ))}
            <div />
            <button
              disabled={busy}
              onClick={() => onDigit('0')}
              className="h-16 rounded-2xl bg-white text-[22px] font-semibold text-ink-900 shadow-soft active:scale-95 active:bg-cream-50 transition disabled:opacity-50"
            >
              0
            </button>
            <button
              disabled={busy || pin.length === 0}
              onClick={onBack}
              className="h-16 rounded-2xl bg-white flex items-center justify-center shadow-soft active:scale-95 transition disabled:opacity-40"
            >
              <Delete size={20} className="text-ink-700" />
            </button>
          </div>
        </div>
      )}

      {(phase as string) === 'loading' && (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 size={22} className="text-brand-600 animate-spin" />
        </div>
      )}
    </div>
  );
}
