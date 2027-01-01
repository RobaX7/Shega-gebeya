import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, UserPlus, ArrowRight, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { BRAND } from '@/config/brand';
import { useToast } from '@/context/ToastContext';
import { cn } from '@/lib/utils';
import { usePageMeta } from '@/hooks/usePageMeta';

type Mode = 'signin' | 'signup';

const INPUT =
  'h-[52px] w-full rounded-[14px] border border-hairline/[0.08] bg-surface2/60 px-4 text-[15px] text-fg outline-none ' +
  'transition placeholder:text-faint focus:border-accent/60 focus:ring-[3px] focus:ring-accent/[0.16]';

/** Desktop field: 44px high, quiet field on the dark glass card. */
const INPUT_D =
  'h-11 w-full rounded-[11px] border border-white/15 bg-white/10 px-3.5 text-[14.5px] text-white outline-none ' +
  'transition placeholder:text-white/40 focus:border-[#3DDC6E] focus:bg-white/15 focus:ring-[3px] focus:ring-[#3DDC6E]/[0.2]';

export default function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { push } = useToast();
  const nav = useNavigate();
  usePageMeta({
    title: 'Sign in | MelaSeek',
    description: 'Sign in to your MelaSeek account.',
    canonical: 'https://melaseek.com/login',
    robots: 'noindex, follow',
  });

  const submit = async () => {
    setError(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    if (mode === 'signup' && !fullName.trim()) { setError('Enter your name'); return; }

    setLoading(true);

    if (mode === 'signup') {
      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: fullName.trim() } }
      });
      setLoading(false);
      if (err) { setError(err.message); return; }
      if (!data.session) {
        push('Account created. You can sign in now.', 'success');
        setMode('signin');
        return;
      }
      push('Welcome to MelaSeek', 'success');
      nav('/', { replace: true });
    } else {
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setLoading(false);
      if (err) { setError(err.message); return; }
      push('Welcome back', 'success');
      nav('/', { replace: true });
    }
  };

  const loginWithGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      // Come back to /login; once the return URL is read the app is signed in
      // and the PostLogin route forwards to the page the user was on.
      const base = import.meta.env.BASE_URL || '/';
      const redirectTo = new URL(`${base.replace(/\/$/, '')}/login`, window.location.origin).toString();
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (err) throw err;
    } catch (err: any) {
      setError(err.message || 'Failed to initialize Google Login');
      setLoading(false);
    }
  };

  return (
    <>
      {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
      <div className="desk:hidden">
    <div className="relative flex min-h-screen flex-col bg-canvas">
      {/* Soft brand wash behind the mark — fades out long before the form. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[340px]"
        style={{
          background:
            'radial-gradient(115% 90% at 50% -12%, rgb(var(--brand) / 0.16) 0%, rgb(var(--brand) / 0.05) 46%, transparent 74%)'
        }}
      />

      <div className="relative flex flex-1 flex-col px-5 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-[calc(env(safe-area-inset-top)+40px)] lg:justify-center">
        <div className="mx-auto w-full max-w-[420px]">
          <header className="flex flex-col items-center text-center">
            <div className="grid h-[104px] w-[104px] place-items-center rounded-[30px] bg-surface shadow-lift ring-1 ring-hairline/[0.06]">
              <img src="/melaseek-mark.svg" alt="MelaSeek" className="h-[92px] w-[92px] object-contain" />
            </div>
            <h1 className="mt-5 text-[26px] font-semibold leading-tight tracking-tighter text-fg">
              MelaSeek
            </h1>
            <p className="mt-1 text-[14px] font-medium text-muted">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </p>
          </header>

          <div className="mt-4 rounded-bento border border-edge bg-surface p-4 shadow-soft">
            <div className="grid grid-cols-2 gap-1 rounded-full bg-surface2 p-1">
              {(['signin', 'signup'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setError(null); }}
                  aria-pressed={mode === m}
                  className={cn(
                    'press h-10 rounded-full text-[13.5px] font-semibold transition-colors duration-200',
                    mode === m ? 'bg-raised text-fg shadow-soft' : 'text-fg/75 hover:text-fg'
                  )}
                >
                  {m === 'signin' ? 'Sign in' : 'Sign up'}
                </button>
              ))}
            </div>

            <p className="mt-3 px-1 text-[12.5px] leading-snug text-muted">
              {mode === 'signin'
                ? 'Sign in to your wallet, orders and saved items.'
                : 'It takes less than a minute.'}
            </p>

            <form className="mt-4 space-y-3.5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              {mode === 'signup' && (
                <Field icon={<User size={15} />} label="Full name">
                  <input
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    className={INPUT}
                  />
                </Field>
              )}

              <Field icon={<Mail size={15} />} label="Email">
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={INPUT}
                />
              </Field>

              <Field icon={<Lock size={15} />} label="Password">
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className={cn(INPUT, 'pr-12')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="press absolute right-2.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-faint"
                  >
                    {showPass ? <Eye size={17} /> : <EyeOff size={17} />}
                  </button>
                </div>
              </Field>

              {mode === 'signin' && (
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <label className="flex items-center gap-2 text-[12.5px] text-muted">
                    <input type="checkbox" className="h-4 w-4 rounded accent-[rgb(var(--brand))]" />
                    Remember me
                  </label>
                  <button type="button" className="text-[11.5px] font-medium text-accent">
                    Forgot password?
                  </button>
                </div>
              )}

              {error && (
                <p className="rounded-tile bg-danger/10 px-3 py-2.5 text-[12.5px] font-medium text-danger">{error}</p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="press mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full bg-solid text-[15.5px] font-semibold text-onbrand shadow-float disabled:opacity-60"
              >
                {loading ? 'Processing…' : (
                  <>{mode === 'signin' ? 'Sign in' : 'Create account'} <ArrowRight size={18} /></>
                )}
              </button>
            </form>

            <div className="my-4 flex items-center gap-3">
              <span className="h-px flex-1 bg-hairline/10" />
              <span className="text-[11.5px] text-faint">or continue with</span>
              <span className="h-px flex-1 bg-hairline/10" />
            </div>

            <button
              type="button"
              onClick={loginWithGoogle}
              disabled={loading}
              className="press flex h-12 w-full items-center justify-center gap-3 rounded-full border border-hairline/[0.14] bg-surface text-[14.5px] font-semibold text-fg disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
                <path fill="#EA4335" d="M12 5.04c1.66 0 3.2.57 4.4 1.7l3.3-3.3C17.7 1.52 15.03.5 12 .5 7.35.5 3.35 3.15 1.45 7.05l3.85 3C6.2 7.2 8.9 5.04 12 5.04z" />
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.45c-.28 1.48-1.12 2.73-2.38 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z" />
                <path fill="#34A853" d="M5.3 14.05c-.25-.74-.39-1.52-.39-2.34 0-.82.14-1.6.39-2.34l-3.85-3C.54 8.15 0 10.01 0 12c0 1.99.54 3.85 1.45 5.63l3.85-3.58z" />
                <path fill="#FBBC05" d="M12 23.5c3.24 0 5.97-1.07 7.96-2.92l-3.7-2.87c-1.03.69-2.35 1.1-4.26 1.1-3.1 0-5.8-2.16-6.7-5.01l-3.85 3C3.35 20.85 7.35 23.5 12 23.5z" />
              </svg>
              Google
            </button>
          </div>

          <div className="mt-5 flex items-center justify-center gap-1.5 text-center text-[11.5px] text-faint">
            <ShieldCheck size={14} className="shrink-0 text-accent" />
            <span>
              By continuing you agree to our{' '}
              <button type="button" onClick={() => nav('/terms')} className="font-semibold text-accent">terms</button>.
            </span>
          </div>
        </div>
      </div>
    </div>
      </div>

      {/* ================= DESKTOP VIEW (>=1024px) ================= */}
      <div className="fixed inset-0 z-40 hidden h-[100dvh] w-screen overflow-hidden bg-[#07140F] desk:block">
        {/* Full-screen photo, object-fit cover, anchored left so the face stays in view. */}
        <img
          src="/login-bg-v3.jpg"
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-left"
        />
        {/* Overlay 1: soft dark-green glow in the top-left corner, behind the logo. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(58% 62% at 0% 0%, rgba(16,74,48,0.62) 0%, rgba(16,74,48,0.26) 38%, rgba(16,74,48,0) 72%)'
          }}
        />
        {/* Overlay 2: bottom gradient from rgba(5,20,14,0.85) to transparent at 50% height. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, rgba(5,20,14,0.85) 0%, rgba(5,20,14,0) 50%)'
          }}
        />

        {/* Logo (top left) and headline (bottom left) */}
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-10 xl:p-14">
          <div className="flex items-center gap-3.5">
            <img src={BRAND.mark} alt="" className="h-12 w-12 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.35)]" />
            <span className="whitespace-nowrap text-[26px] font-semibold leading-none tracking-tight text-white [text-shadow:0_2px_14px_rgba(0,0,0,0.5)]">
              {BRAND.wordmark.lead}<span className="text-[#2EBD6B]">{BRAND.wordmark.tail}</span>
            </span>
          </div>

          <div className="max-w-[560px]">
            <h1 className="text-[38px] font-bold leading-[1.08] tracking-[-0.03em] text-white [text-shadow:0_2px_18px_rgba(0,0,0,0.45)] xl:text-[50px]">
              Buy and sell digital. Safely.
            </h1>
            <p className="mt-3 max-w-[460px] text-[16px] leading-relaxed text-white/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.45)]">
              Shop products or make a deal, with your money protected by escrow.
            </p>
          </div>
        </div>

        {/* Floating dark frosted glass form card, 420px, right side over the dark area.
            Compact so sign up fits at 1280x600; on shorter screens the card scrolls. */}
        <div className="absolute right-8 top-1/2 z-20 w-[420px] -translate-y-1/2 xl:right-14">
          <div className="max-h-[calc(100dvh-64px)] overflow-y-auto overscroll-contain rounded-[24px] border border-white/[0.14] bg-[#0A1D15]/60 p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-2xl">
            <h2 className="text-[24px] font-bold leading-tight tracking-[-0.03em] text-white">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </h2>
            <p className="mt-0.5 text-[14px] text-white/65">
              {mode === 'signin'
                ? 'Sign in to your wallet, orders and saved items.'
                : 'It takes less than a minute.'}
            </p>

            <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-full bg-white/10 p-1">
              {(['signin', 'signup'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setError(null); }}
                  aria-pressed={mode === m}
                  className={cn(
                    'flex h-9 items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold transition-colors duration-200',
                    mode === m ? 'bg-white/20 text-white shadow-[0_1px_3px_rgba(0,0,0,0.2)]' : 'text-white/60 hover:text-white'
                  )}
                >
                  {m === 'signin' ? <User size={15} /> : <UserPlus size={15} />}
                  {m === 'signin' ? 'Sign in' : 'Sign up'}
                </button>
              ))}
            </div>

            <form className="mt-3.5 space-y-2.5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              {/* Sign up: name and email are short, so they share one row. */}
              <div className={cn(mode === 'signup' && 'grid grid-cols-2 gap-2.5')}>
                {mode === 'signup' && (
                  <Field icon={<User size={15} />} label="Full name" light>
                    <input
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name"
                      className={INPUT_D}
                    />
                  </Field>
                )}

                <Field icon={<Mail size={15} />} label="Email" light>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={INPUT_D}
                  />
                </Field>
              </div>

              <Field icon={<Lock size={15} />} label="Password" light>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submit()}
                    placeholder="At least 6 characters"
                    className={cn(INPUT_D, 'pr-12')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-[#8A8A8E]"
                  >
                    {showPass ? <Eye size={17} /> : <EyeOff size={17} />}
                  </button>
                </div>
              </Field>

              {error && (
                <p className="rounded-[10px] bg-red-500/20 px-3 py-2 text-[12.5px] font-medium leading-snug text-red-200 ring-1 ring-red-400/30">{error}</p>
              )}

              <button type="submit" disabled={loading} className="d-btn d-btn-primary mt-2 w-full">
                {loading ? 'Processing…' : (
                  <>{mode === 'signin' ? 'Sign in' : 'Create account'} <ArrowRight size={17} /></>
                )}
              </button>
            </form>

            <div className="my-3 flex items-center gap-3">
              <span className="h-px flex-1 bg-white/15" />
              <span className="text-[12px] text-white/55">or continue with</span>
              <span className="h-px flex-1 bg-white/15" />
            </div>

            <button
              type="button"
              onClick={loginWithGoogle}
              disabled={loading}
              className="flex h-10 w-full items-center justify-center gap-2.5 rounded-full border border-white/15 bg-white/10 text-[14px] font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
                <path fill="#EA4335" d="M12 5.04c1.66 0 3.2.57 4.4 1.7l3.3-3.3C17.7 1.52 15.03.5 12 .5 7.35.5 3.35 3.15 1.45 7.05l3.85 3C6.2 7.2 8.9 5.04 12 5.04z" />
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.45c-.28 1.48-1.12 2.73-2.38 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z" />
                <path fill="#34A853" d="M5.3 14.05c-.25-.74-.39-1.52-.39-2.34 0-.82.14-1.6.39-2.34l-3.85-3C.54 8.15 0 10.01 0 12c0 1.99.54 3.85 1.45 5.63l3.85-3.58z" />
                <path fill="#FBBC05" d="M12 23.5c3.24 0 5.97-1.07 7.96-2.92l-3.7-2.87c-1.03.69-2.35 1.1-4.26 1.1-3.1 0-5.8-2.16-6.7-5.01l-3.85 3C3.35 20.85 7.35 23.5 12 23.5z" />
              </svg>
              Google
            </button>

            <div className="mt-3 flex items-center justify-center gap-1.5 text-center text-[12px] text-white/60">
              <ShieldCheck size={14} className="shrink-0 text-[#3DDC6E]" />
              <span>
                By continuing you agree to our{' '}
                <button type="button" onClick={() => nav('/terms')} className="font-semibold text-[#3DDC6E]">terms</button>.
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function Field({ icon, label, children, light }: { icon: React.ReactNode; label: string; children: React.ReactNode; light?: boolean }) {
  return (
    <label className="block">
      <span className={cn('mb-1 flex items-center gap-1.5 px-1 text-[11.5px] font-semibold', light ? 'text-white/65' : 'text-muted')}>
        {icon}{label}
      </span>
      {children}
    </label>
  );
}
