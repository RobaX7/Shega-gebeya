import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, ArrowRight, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import Segmented from '@/components/ui/Segmented';

type Mode = 'signin' | 'signup';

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
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin }
      });
      if (err) throw err;
    } catch (err: any) {
      setError(err.message || 'Failed to initialize Google Login');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-[420px]">
          {/* Brand */}
          <div className="flex flex-col items-center text-center">
            <img src="/logo.png" alt="Shega Gebeya" className="h-16 w-16 rounded-[20px] object-contain" />
            <h1 className="mt-4 text-[30px] font-light leading-tight tracking-tighter text-fg">Shega Gebeya</h1>
            <p className="mt-1 text-[30px] font-light leading-tight tracking-tighter text-faint">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </p>
            <p className="mt-2 text-[13px] text-muted">
              {mode === 'signin' ? 'Sign in to your wallet, orders and saved items.' : 'It takes less than a minute.'}
            </p>
          </div>

          <div className="mt-6">
            <Segmented<Mode>
              items={[{ key: 'signin', label: 'Sign in' }, { key: 'signup', label: 'Sign up' }]}
              value={mode}
              onChange={(v) => { setMode(v); setError(null); }}
              className="flex justify-center"
            />
          </div>

          <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {mode === 'signup' && (
              <Field icon={<User size={17} />} label="Full name">
                <input
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your name"
                  className="inp"
                />
              </Field>
            )}

            <Field icon={<Mail size={17} />} label="Email">
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="inp"
              />
            </Field>

            <Field icon={<Lock size={17} />} label="Password">
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="inp pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="press absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-faint"
              >
                {showPass ? <Eye size={17} /> : <EyeOff size={17} />}
              </button>
            </Field>

            {mode === 'signin' && (
              <div className="flex items-center justify-between px-1 pt-0.5">
                <label className="flex items-center gap-2 text-[12.5px] text-muted">
                  <input type="checkbox" className="h-4 w-4 rounded accent-[rgb(var(--brand))]" />
                  Remember me
                </label>
                <button type="button" className="text-[12.5px] font-semibold text-accent">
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
              className="press flex h-14 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15.5px] font-semibold text-onbrand shadow-float disabled:opacity-60"
            >
              {loading ? 'Processing…' : (
                <>{mode === 'signin' ? 'Sign in' : 'Create account'} <ArrowRight size={18} /></>
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-hairline/10" />
            <span className="text-[11.5px] text-faint">or continue with</span>
            <span className="h-px flex-1 bg-hairline/10" />
          </div>

          <button
            type="button"
            onClick={loginWithGoogle}
            disabled={loading}
            className="press flex h-14 w-full items-center justify-center gap-3 rounded-full bg-surface text-[14.5px] font-semibold text-fg shadow-soft disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
              <path fill="#EA4335" d="M12 5.04c1.66 0 3.2.57 4.4 1.7l3.3-3.3C17.7 1.52 15.03.5 12 .5 7.35.5 3.35 3.15 1.45 7.05l3.85 3C6.2 7.2 8.9 5.04 12 5.04z" />
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.45c-.28 1.48-1.12 2.73-2.38 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z" />
              <path fill="#34A853" d="M5.3 14.05c-.25-.74-.39-1.52-.39-2.34 0-.82.14-1.6.39-2.34l-3.85-3C.54 8.15 0 10.01 0 12c0 1.99.54 3.85 1.45 5.63l3.85-3.58z" />
              <path fill="#FBBC05" d="M12 23.5c3.24 0 5.97-1.07 7.96-2.92l-3.7-2.87c-1.03.69-2.35 1.1-4.26 1.1-3.1 0-5.8-2.16-6.7-5.01l-3.85 3C3.35 20.85 7.35 23.5 12 23.5z" />
            </svg>
            Google
          </button>

          <div className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11.5px] text-faint">
            <ShieldCheck size={14} className="shrink-0 text-accent" />
            <span>
              By continuing you agree to our{' '}
              <button type="button" onClick={() => nav('/terms')} className="font-semibold text-accent">terms</button>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <label className="relative block">
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-muted">
        {icon}{label}
      </span>
      <span className="relative block">
        {children}
      </span>
    </label>
  );
}
