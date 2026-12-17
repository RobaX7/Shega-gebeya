import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, UserPlus, ArrowRight, Wallet, Zap, Headphones, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { cn } from '@/lib/utils';

type Mode = 'signin' | 'signup';

const INPUT =
  'h-[52px] w-full rounded-[14px] border border-hairline/[0.08] bg-surface2/60 px-4 text-[15px] text-fg outline-none ' +
  'transition placeholder:text-faint focus:border-accent/60 focus:ring-[3px] focus:ring-accent/[0.16]';

export default function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Desktop: the whole login is a fixed-size artboard that is scaled to fit the window (no scrolling at any zoom)
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const fit = () => {
      const el = stageRef.current;
      if (!el || !el.offsetWidth || !el.offsetHeight) return;
      const s = Math.min((window.innerWidth - 32) / el.offsetWidth, (window.innerHeight - 32) / el.offsetHeight, 1.35);
      setScale(Math.max(0.4, s));
    };
    fit();
    window.addEventListener('resize', fit);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    return () => { window.removeEventListener('resize', fit); ro?.disconnect(); };
  }, [mode]);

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

      {/* ================= DESKTOP VIEW (old backup design) ================= */}
      <div className="hidden lg:flex fixed inset-0 z-40 items-center justify-center overflow-hidden bg-[#e4f3ea]">
        <div
          ref={stageRef}
          className="relative grid min-h-[675px] shrink-0"
          style={{ width: 1200, transform: `scale(${scale})`, transformOrigin: 'center center' }}
        >
          {/* tagline */}
          <div className="absolute top-2 right-[4.5%] z-30 text-right">
            <p className="text-[14px] font-extrabold text-[#0a7a3c] leading-none">Shop Smart. <span className="text-[#0a4d2c]">Live Better.</span></p>
            <svg viewBox="0 0 160 10" className="w-32 ml-auto mt-1" fill="none"><path d="M2 7 C 40 1, 100 1, 158 6" stroke="#f5b400" strokeWidth="3" strokeLinecap="round" /></svg>
          </div>

          {/* green brand panel */}
          <div
            className="absolute left-2 top-3 bottom-3 w-[54%] rounded-[44px] overflow-hidden text-white shadow-[0_30px_80px_-30px_rgba(6,78,45,0.6)]"
            style={{ background: 'linear-gradient(140deg,#0b6a3b 0%,#0a5c33 50%,#07472a 100%)' }}
          >
            <div
              className="absolute inset-0 opacity-[0.07]"
              style={{ backgroundImage: 'repeating-linear-gradient(45deg,#fff 0 2px,transparent 2px 26px),repeating-linear-gradient(-45deg,#fff 0 2px,transparent 2px 26px)', maskImage: 'linear-gradient(90deg,transparent 30%,#000 100%)', WebkitMaskImage: 'linear-gradient(90deg,transparent 30%,#000 100%)' }}
            />
            <svg viewBox="0 0 600 150" preserveAspectRatio="xMinYMax slice" className="absolute bottom-0 left-0 w-full h-[24%] opacity-[0.35]" fill="#04361f">
              <rect x="10" y="95" width="26" height="55" /><rect x="40" y="75" width="18" height="75" /><rect x="62" y="100" width="30" height="50" />
              <rect x="100" y="85" width="22" height="65" /><rect x="128" y="105" width="34" height="45" />
              <path d="M190 150 V100 h14 V92 h8 V100 h14 V150z" /><rect x="236" y="90" width="48" height="60" /><path d="M244 90 a16 16 0 0 1 32 0z" />
              <rect x="296" y="110" width="60" height="40" /><rect x="362" y="80" width="24" height="70" /><rect x="392" y="100" width="28" height="50" />
              <rect x="440" y="40" width="9" height="110" /><circle cx="444.5" cy="34" r="9" /><rect x="436" y="60" width="17" height="6" />
              <rect x="470" y="95" width="30" height="55" /><rect x="506" y="70" width="22" height="80" /><rect x="534" y="105" width="40" height="45" /><rect x="580" y="88" width="20" height="62" />
            </svg>

            <div className="relative z-10 h-full flex flex-col justify-between px-12 pt-9 pb-6">
              <div className="flex items-center gap-4">
                <img src="/logo.png" alt="Shega Gebeya" className="w-14 h-14 rounded-full object-cover ring-[3px] ring-[#f5b400]/80" />
                <span className="text-[32px] font-extrabold tracking-tight">Shega <span className="text-[#f5b400]">Gebeya</span></span>
              </div>

              <div>
                <span className="inline-flex items-center gap-2.5 rounded-full bg-white/10 pl-2 pr-4 py-1.5 text-[13px] font-medium">
                  <svg viewBox="0 0 28 28" className="w-6 h-6 rounded-full overflow-hidden">
                    <rect width="28" height="9.4" fill="#078930" /><rect y="9.4" width="28" height="9.3" fill="#fcdd09" /><rect y="18.7" width="28" height="9.3" fill="#da121a" />
                    <circle cx="14" cy="14" r="5.4" fill="#0f47af" /><circle cx="14" cy="14" r="2" fill="#fcdd09" />
                  </svg>
                  Ethiopia’s Digital Marketplace
                </span>

                <h1 className="mt-4 text-[50px] leading-[1.03] font-extrabold tracking-tight">
                  Ethiopia’s digital<br />
                  <span className="relative inline-block text-[#f5b400]">
                    marketplace.
                    <svg viewBox="0 0 300 12" className="absolute left-[8%] -bottom-1 w-[80%]" fill="none"><path d="M2 8 C 70 1, 170 1, 298 5" stroke="#f5b400" strokeWidth="3.5" strokeLinecap="round" /></svg>
                  </span>
                </h1>
                <p className="mt-3 text-[20px] text-white/85">Buy. Download. Done.</p>

                <ul className="mt-6 space-y-3">
                  {[
                    { icon: Wallet, t: 'Pay from your wallet', s: 'Fast & secure payments' },
                    { icon: Zap, t: 'Track every order', s: 'Know your order status' },
                    { icon: Headphones, t: 'Support on each order', s: 'We’re here to help' }
                  ].map(({ icon: Icon, t, s }) => (
                    <li key={t} className="flex items-center gap-3.5">
                      <span className="w-[46px] h-[46px] rounded-full bg-[#06452a] ring-1 ring-[#f5b400]/40 flex items-center justify-center shrink-0 text-[#f5b400]">
                        <Icon size={20} strokeWidth={2.2} />
                      </span>
                      <span>
                        <span className="block text-[16px] font-bold leading-tight">{t}</span>
                        <span className="block text-[12.5px] text-white/75 mt-0.5">{s}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <p className="text-[11.5px] text-white/70">© Shega Gebeya. All rights reserved.</p>
            </div>
          </div>

          {/* form card (yellow edge peeks out behind it) */}
          <div className="relative ml-[44%] mr-[4.5%] mt-12 mb-4">
            <div
              className="absolute -left-3.5 -top-2.5 right-0 -bottom-1.5 z-10 bg-[#f5b400]"
              style={{ borderRadius: '190px 52px 52px 190px / 150px 52px 52px 190px' }}
            />
            <div
              className="relative z-20 h-full bg-white shadow-[0_30px_80px_-30px_rgba(6,78,45,0.35)] pl-[9%] pr-[7%] py-8 flex flex-col justify-center"
              style={{ borderRadius: '190px 52px 52px 190px / 150px 52px 52px 190px' }}
            >
              <h2 className="text-center text-[46px] leading-none font-extrabold tracking-tight text-[#0a4d2c]">
                {mode === 'signin' ? 'Welcome back' : 'Create account'}
              </h2>
              <p className="mt-2.5 text-center text-[16px] text-ink-500">
                {mode === 'signin' ? 'Sign in to continue to your wallet and orders.' : 'It takes less than a minute.'}
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3.5">
                <button
                  onClick={() => { setMode('signin'); setError(null); }}
                  className={`h-[50px] rounded-2xl flex items-center justify-center gap-2.5 text-[15px] font-semibold transition ${mode === 'signin' ? 'text-white bg-gradient-to-r from-[#0a6b3a] to-[#12994d] shadow-[0_8px_20px_-6px_rgba(10,107,58,0.6)]' : 'bg-ink-50 border border-ink-900/[0.06] text-ink-700 hover:bg-ink-100'}`}
                >
                  <User size={18} /> Sign in
                </button>
                <button
                  onClick={() => { setMode('signup'); setError(null); }}
                  className={`h-[50px] rounded-2xl flex items-center justify-center gap-2.5 text-[15px] font-semibold transition ${mode === 'signup' ? 'text-white bg-gradient-to-r from-[#0a6b3a] to-[#12994d] shadow-[0_8px_20px_-6px_rgba(10,107,58,0.6)]' : 'bg-ink-50 border border-ink-900/[0.06] text-ink-700 hover:bg-ink-100'}`}
                >
                  <UserPlus size={18} /> Sign up
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {mode === 'signup' && (
                  <div className="relative">
                    <User size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
                    <input
                      type="text"
                      autoComplete="name"
                      placeholder="Full name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full h-[52px] pl-11 pr-4 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[15px] placeholder:text-ink-400"
                    />
                  </div>
                )}
                <div className="relative">
                  <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="Email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-[52px] pl-11 pr-4 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[15px] placeholder:text-ink-400"
                  />
                </div>
                <div className="relative">
                  <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submit()}
                    className="w-full h-[52px] pl-11 pr-12 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[15px] placeholder:text-ink-400"
                  />
                  <button type="button" onClick={() => setShowPass((v) => !v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-900" aria-label="Show password">
                    {showPass ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </div>

                {error && <p className="text-[13px] text-red-600">{error}</p>}

                <button
                  disabled={loading}
                  onClick={submit}
                  className="w-full h-[52px] rounded-full bg-gradient-to-r from-[#0a7a3c] to-[#16a34a] text-white text-[18px] font-bold flex items-center justify-center gap-2.5 shadow-[0_12px_28px_-8px_rgba(10,122,60,0.7)] hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60"
                >
                  {loading ? (mode === 'signup' ? 'Creating account…' : 'Signing in…') : (<>{mode === 'signup' ? 'Create account' : 'Sign in'} <ArrowRight size={19} /></>)}
                </button>

                <div className="flex items-center gap-3 text-[12px] text-ink-400">
                  <span className="flex-1 h-px bg-ink-900/10" /> or <span className="flex-1 h-px bg-ink-900/10" />
                </div>

                {/* Desktop: Google Button */}
                <button
                  type="button"
                  onClick={loginWithGoogle}
                  disabled={loading}
                  className="w-full h-[50px] rounded-full bg-white border border-ink-900/15 text-ink-900 text-[15px] font-semibold flex items-center justify-center gap-3 hover:bg-ink-50 hover:shadow-md active:scale-[0.99] transition disabled:opacity-50"
                >
                  <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden>
                    <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
                    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                    <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
                  </svg>
                  Continue with Google
                </button>
              </div>

              <p className="mt-4 text-center text-[11.5px] text-ink-500">
                By continuing, you agree to Shega Gebeya’s <span className="text-[#0a7a3c] font-semibold cursor-pointer" onClick={() => nav('/terms')}>Terms &amp; Privacy Policy</span>.
              </p>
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
