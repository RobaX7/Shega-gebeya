import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, UserPlus, ArrowRight, Wallet, Zap, Headphones, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { cn } from '@/lib/utils';

type Mode = 'signin' | 'signup';

const INPUT =
  'h-[52px] w-full rounded-[14px] border border-hairline/[0.08] bg-surface2/60 px-4 text-[15px] text-fg outline-none ' +
  'transition placeholder:text-faint focus:border-accent/60 focus:ring-[3px] focus:ring-accent/[0.16]';

const PERKS = [
  { icon: Wallet, title: 'Pay from your wallet', sub: 'Top up with Telebirr or CBE' },
  { icon: Zap, title: 'Instant delivery', sub: 'Digital goods arrive right after payment' },
  { icon: Headphones, title: 'Support on each order', sub: 'Help is one message away' }
];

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
      push('Welcome to Shega Gebeya', 'success');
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
      {/* ================= MOBILE VIEW (unchanged) ================= */}
      <div className="lg:hidden">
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
              <img src="/logo.png" alt="Shega Gebeya" className="h-[92px] w-[92px] object-contain" />
            </div>
            <h1 className="mt-5 text-[26px] font-semibold leading-tight tracking-tighter text-fg">
              Shega Gebeya
            </h1>
            <p className="mt-1 text-[14px] font-medium text-muted">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </p>
          </header>

          <div className="mt-4 rounded-bento border border-hairline/[0.06] bg-surface p-4 shadow-soft">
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

      {/* ================= DESKTOP VIEW ================= */}
      <div className="hidden lg:flex fixed inset-0 z-40 overflow-y-auto bg-canvas">
        <div className="m-auto grid w-full max-w-[1220px] grid-cols-[1.05fr_1fr] gap-6 p-6">
          {/* Brand panel: dark artwork on purpose, same as the home hero */}
          <aside className="relative isolate flex min-h-[640px] flex-col justify-between overflow-hidden rounded-[36px] bg-[#04140e] p-11 text-white">
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div className="absolute inset-0 bg-[radial-gradient(115%_90%_at_0%_0%,#0c3f27_0%,#072a1b_46%,#04140e_100%)]" />
              <div className="absolute -left-24 top-1/3 h-[380px] w-[380px] rounded-full bg-brand-500/25 blur-[120px]" />
              <div className="absolute -right-16 -top-24 h-[320px] w-[320px] rounded-full bg-[#f5b400]/20 blur-[120px]" />
              <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(75%_65%_at_40%_35%,#000,transparent)]" />
              <div className="absolute -bottom-28 -right-28 h-[440px] w-[440px] rounded-full border border-white/10" />
              <div className="absolute -bottom-12 -right-12 h-[310px] w-[310px] rounded-full border border-[#f5b400]/30" />
              <span className="absolute bottom-[38%] right-[34%] h-2 w-2 rounded-full bg-[#f5b400] shadow-[0_0_16px_4px_rgba(245,180,0,0.45)]" />
            </div>

            <div className="relative z-10 flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center overflow-hidden rounded-[14px] bg-white p-1">
                <img src="/logo.png" alt="" className="h-full w-full object-contain" />
              </span>
              <span className="text-[20px] font-semibold tracking-tight">Shega Gebeya</span>
            </div>

            <div className="relative z-10">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-medium text-white/75 backdrop-blur">
                <svg viewBox="0 0 28 28" className="h-4 w-4 overflow-hidden rounded-full" aria-hidden>
                  <rect width="28" height="9.4" fill="#078930" />
                  <rect y="9.4" width="28" height="9.3" fill="#fcdd09" />
                  <rect y="18.7" width="28" height="9.3" fill="#da121a" />
                  <circle cx="14" cy="14" r="5.4" fill="#0f47af" />
                  <circle cx="14" cy="14" r="2" fill="#fcdd09" />
                </svg>
                Ethiopia’s digital marketplace
              </span>

              <h1 className="mt-5 text-[48px] font-extrabold leading-[1.04] tracking-tight">
                Buy. Download.
                <br />
                <span className="bg-gradient-to-r from-[#f5b400] via-[#ffd766] to-[#b3e5c6] bg-clip-text text-transparent">
                  Done.
                </span>
              </h1>
              <p className="mt-4 max-w-[40ch] text-[16px] leading-relaxed text-white/70">
                AI tools, game top-ups, subscriptions and seller services — paid in Birr.
              </p>

              <ul className="mt-8 space-y-4">
                {PERKS.map(({ icon: Icon, title, sub }) => (
                  <li key={title} className="flex items-center gap-3.5">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-[#f5b400]">
                      <Icon size={18} strokeWidth={2} />
                    </span>
                    <span>
                      <span className="block text-[14.5px] font-semibold leading-tight">{title}</span>
                      <span className="mt-0.5 block text-[12.5px] text-white/60">{sub}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="relative z-10 text-[12px] text-white/45">© Shega Gebeya. All rights reserved.</p>
          </aside>

          {/* Form panel */}
          <div className="flex flex-col justify-center rounded-[36px] border border-hairline/[0.06] bg-surface p-9 shadow-soft xl:p-11">
            <div className="mx-auto w-full max-w-[400px]">
              <h2 className="text-[30px] font-semibold leading-tight tracking-tight text-fg">
                {mode === 'signin' ? 'Welcome back' : 'Create your account'}
              </h2>
              <p className="mt-1.5 text-[14px] text-muted">
                {mode === 'signin'
                  ? 'Sign in to your wallet, orders and saved items.'
                  : 'It takes less than a minute.'}
              </p>

              <div className="mt-6 grid grid-cols-2 gap-1 rounded-full bg-surface2 p-1">
                {(['signin', 'signup'] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { setMode(m); setError(null); }}
                    aria-pressed={mode === m}
                    className={cn(
                      'press flex h-10 items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold transition-colors duration-200',
                      mode === m ? 'bg-raised text-fg shadow-soft' : 'text-fg/75 hover:text-fg'
                    )}
                  >
                    {m === 'signin' ? <User size={15} /> : <UserPlus size={15} />}
                    {m === 'signin' ? 'Sign in' : 'Sign up'}
                  </button>
                ))}
              </div>

              <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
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
                      onKeyDown={(e) => e.key === 'Enter' && submit()}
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

                {error && (
                  <p className="rounded-tile bg-danger/10 px-3 py-2.5 text-[12.5px] font-medium text-danger">{error}</p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="press flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-solid text-[15px] font-semibold text-onbrand shadow-soft transition hover:opacity-95 disabled:opacity-60"
                >
                  {loading ? 'Processing…' : (
                    <>{mode === 'signin' ? 'Sign in' : 'Create account'} <ArrowRight size={17} /></>
                  )}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-hairline/10" />
                <span className="text-[12px] text-faint">or continue with</span>
                <span className="h-px flex-1 bg-hairline/10" />
              </div>

              <button
                type="button"
                onClick={loginWithGoogle}
                disabled={loading}
                className="press flex h-12 w-full items-center justify-center gap-3 rounded-full border border-hairline/[0.12] bg-surface text-[14px] font-semibold text-fg transition hover:bg-surface2 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
                  <path fill="#EA4335" d="M12 5.04c1.66 0 3.2.57 4.4 1.7l3.3-3.3C17.7 1.52 15.03.5 12 .5 7.35.5 3.35 3.15 1.45 7.05l3.85 3C6.2 7.2 8.9 5.04 12 5.04z" />
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.45c-.28 1.48-1.12 2.73-2.38 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z" />
                  <path fill="#34A853" d="M5.3 14.05c-.25-.74-.39-1.52-.39-2.34 0-.82.14-1.6.39-2.34l-3.85-3C.54 8.15 0 10.01 0 12c0 1.99.54 3.85 1.45 5.63l3.85-3.58z" />
                  <path fill="#FBBC05" d="M12 23.5c3.24 0 5.97-1.07 7.96-2.92l-3.7-2.87c-1.03.69-2.35 1.1-4.26 1.1-3.1 0-5.8-2.16-6.7-5.01l-3.85 3C3.35 20.85 7.35 23.5 12 23.5z" />
                </svg>
                Google
              </button>

              <div className="mt-6 flex items-center justify-center gap-1.5 text-center text-[12px] text-faint">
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
    </>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 px-1 text-[12px] font-semibold text-muted">
        {icon}{label}
      </span>
      {children}
    </label>
  );
}
