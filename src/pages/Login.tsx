import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Wallet, PackageCheck, LifeBuoy } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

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

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Enter a valid email address');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (mode === 'signup' && !fullName.trim()) {
      setError('Enter your name');
      return;
    }

    setLoading(true);

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: fullName.trim() } }
      });
      setLoading(false);
      if (error) { setError(error.message); return; }
      if (!data.session) {
        push('Account created. You can sign in now.', 'success');
        setMode('signin');
        return;
      }
      push('Welcome to Shega Gebeya', 'success');
      nav('/', { replace: true });
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });
      setLoading(false);
      if (error) { setError(error.message); return; }
      push('Welcome back', 'success');
      nav('/', { replace: true });
    }
  };

  return (
    <div className="lg:grid lg:grid-cols-[1.05fr_1fr] lg:max-w-[1000px] lg:mx-auto lg:my-12 lg:rounded-[36px] lg:overflow-hidden lg:shadow-apple-lg lg:bg-white">
      {/* Desktop only: brand panel */}
      <aside className="hidden lg:flex relative overflow-hidden flex-col justify-between bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 text-white p-12">
        <div className="absolute -right-24 -top-24 w-80 h-80 rounded-full bg-white/15 blur-3xl" />
        <div className="absolute -left-20 bottom-0 w-72 h-72 rounded-full bg-brand-300/30 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <img src="/logo.png" alt="" className="w-12 h-12 rounded-full object-cover ring-2 ring-white/40" />
          <span className="text-[18px] font-bold tracking-tight">Shega Gebeya</span>
        </div>
        <div className="relative">
          <h1 className="text-[40px] leading-[1.08] font-extrabold tracking-tight">
            Ethiopia's digital marketplace.
          </h1>
          <p className="mt-3 text-[18px] text-white/85 font-medium">Buy. Download. Done.</p>
          <ul className="mt-9 space-y-4">
            {[
              { icon: Wallet, t: 'Pay from your wallet', s: 'Top up with Telebirr' },
              { icon: PackageCheck, t: 'Track every order', s: 'Everything lives in My Products' },
              { icon: LifeBuoy, t: 'Support on each order', s: 'Ask for help from the order itself' }
            ].map(({ icon: Icon, t, s }) => (
              <li key={t} className="flex items-center gap-4">
                <span className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur ring-1 ring-white/25 flex items-center justify-center shrink-0">
                  <Icon size={20} />
                </span>
                <span>
                  <span className="block text-[15px] font-bold leading-tight">{t}</span>
                  <span className="block text-[13px] text-white/75 mt-0.5">{s}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-[12px] text-white/60">© Shega Gebeya</p>
      </aside>

    <div className="min-h-full flex flex-col px-6 pt-16 pb-10 bg-white lg:min-h-0 lg:justify-center lg:px-14 lg:py-14">
      <div className="hidden lg:block mb-7">
        <h2 className="text-[30px] font-bold tracking-tight">{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
        <p className="mt-1.5 text-[14px] text-ink-400">
          {mode === 'signin' ? 'Sign in to continue to your wallet and orders.' : 'It takes less than a minute.'}
        </p>
      </div>
      <div className="flex flex-col items-center lg:hidden">
        <img src="/logo.png" alt="Shega Gebeya" className="w-20 h-20 rounded-3xl object-cover" />
        <h1 className="mt-5 text-2xl font-bold tracking-tight">Shega Gebeya</h1>
        <p className="mt-1 text-sm text-ink-500 text-center max-w-xs">
          Ethiopia's digital marketplace. Buy. Download. Done.
        </p>
      </div>

      <div className="mt-10 lg:mt-0 flex bg-ink-900/5 rounded-2xl p-1">
        <button
          onClick={() => { setMode('signin'); setError(null); }}
          className={`flex-1 h-10 rounded-xl text-sm font-semibold transition ${mode === 'signin' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}
        >
          Sign in
        </button>
        <button
          onClick={() => { setMode('signup'); setError(null); }}
          className={`flex-1 h-10 rounded-xl text-sm font-semibold transition ${mode === 'signup' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}
        >
          Sign up
        </button>
      </div>

      <div className="mt-6 space-y-3">
        {mode === 'signup' && (
          <div>
            <label className="block text-xs font-semibold text-ink-700 mb-1">Full name</label>
            <input
              type="text"
              autoComplete="name"
              placeholder="Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-12 px-4 rounded-2xl border border-ink-900/10 lg:bg-ink-50 lg:border-transparent lg:focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-ink-700 mb-1">Email</label>
          <input
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-12 px-4 rounded-2xl border border-ink-900/10 lg:bg-ink-50 lg:border-transparent lg:focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-700 mb-1">Password</label>
          <div className="relative">
            <input
              type={showPass ? 'text' : 'password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              className="w-full h-12 px-4 pr-12 rounded-2xl border border-ink-900/10 lg:bg-ink-50 lg:border-transparent lg:focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink-500"
            >
              {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <button
          disabled={loading}
          onClick={submit}
          className="w-full h-12 rounded-2xl bg-brand-600 lg:hover:bg-brand-700 lg:shadow-md text-white font-semibold active:scale-[0.98] transition disabled:opacity-60"
        >
          {loading
            ? (mode === 'signup' ? 'Creating account…' : 'Signing in…')
            : (mode === 'signup' ? 'Create account' : 'Sign in')}
        </button>
      </div>

      <div className="mt-auto pt-10 text-center text-[11px] text-ink-300">
        By continuing you agree to Shega Gebeya's terms.
      </div>
    </div>
    </div>
  );
}
