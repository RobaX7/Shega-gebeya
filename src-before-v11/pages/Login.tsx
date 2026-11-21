import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, UserPlus, ArrowRight, Wallet, Zap, Headphones } from 'lucide-react';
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
    <>
      <div className="lg:hidden">
    <div className="min-h-full flex flex-col px-6 pt-16 pb-10 bg-white">
      <div className="flex flex-col items-center">
        <img src="/logo.png" alt="Shega Gebeya" className="w-20 h-20 rounded-3xl object-cover" />
        <h1 className="mt-5 text-2xl font-bold tracking-tight">Shega Gebeya</h1>
        <p className="mt-1 text-sm text-ink-500 text-center max-w-xs">
          Ethiopia's digital marketplace. Buy. Download. Done.
        </p>
      </div>

      <div className="mt-10 flex bg-ink-900/5 rounded-2xl p-1">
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
              className="w-full h-12 px-4 rounded-2xl border border-ink-900/10 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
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
            className="w-full h-12 px-4 rounded-2xl border border-ink-900/10 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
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
              className="w-full h-12 px-4 pr-12 rounded-2xl border border-ink-900/10 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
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
          className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-60"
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

      {/* ================= DESKTOP (1024px and up) ================= */}
      <div className="hidden lg:block relative my-6 min-h-[640px]">
        {/* tagline */}
        <div className="absolute top-1 right-[4.5%] z-30 text-right">
          <p className="text-[15px] font-extrabold text-[#0a7a3c] leading-none">Shop Smart. <span className="text-[#0a4d2c]">Live Better.</span></p>
          <svg viewBox="0 0 160 10" className="w-36 ml-auto mt-1" fill="none"><path d="M2 7 C 40 1, 100 1, 158 6" stroke="#f5b400" strokeWidth="3" strokeLinecap="round" /></svg>
        </div>

        {/* green brand panel */}
        <div
          className="absolute inset-y-0 left-0 w-[54%] rounded-[44px] overflow-hidden text-white shadow-[0_30px_80px_-30px_rgba(6,78,45,0.6)]"
          style={{ background: 'linear-gradient(140deg,#0b6a3b 0%,#0a5c33 50%,#07472a 100%)' }}
        >
          {/* faint pattern */}
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{ backgroundImage: 'repeating-linear-gradient(45deg,#fff 0 2px,transparent 2px 26px),repeating-linear-gradient(-45deg,#fff 0 2px,transparent 2px 26px)', maskImage: 'linear-gradient(90deg,transparent 30%,#000 100%)', WebkitMaskImage: 'linear-gradient(90deg,transparent 30%,#000 100%)' }}
          />

          {/* skyline */}
          <svg viewBox="0 0 600 150" preserveAspectRatio="xMinYMax slice" className="absolute bottom-0 left-0 w-full h-[24%] opacity-[0.35]" fill="#04361f">
            <rect x="10" y="95" width="26" height="55" /><rect x="40" y="75" width="18" height="75" /><rect x="62" y="100" width="30" height="50" />
            <rect x="100" y="85" width="22" height="65" /><rect x="128" y="105" width="34" height="45" />
            <path d="M190 150 V100 h14 V92 h8 V100 h14 V150z" /><rect x="236" y="90" width="48" height="60" /><path d="M244 90 a16 16 0 0 1 32 0z" />
            <rect x="296" y="110" width="60" height="40" /><rect x="362" y="80" width="24" height="70" /><rect x="392" y="100" width="28" height="50" />
            <rect x="440" y="40" width="9" height="110" /><circle cx="444.5" cy="34" r="9" /><rect x="436" y="60" width="17" height="6" />
            <rect x="470" y="95" width="30" height="55" /><rect x="506" y="70" width="22" height="80" /><rect x="534" y="105" width="40" height="45" /><rect x="580" y="88" width="20" height="62" />
          </svg>

          <div className="relative z-10 h-full flex flex-col justify-between px-[8%] pt-10 pb-7">
            <div className="flex items-center gap-4">
              <img src="/logo.png" alt="Shega Gebeya" className="w-16 h-16 rounded-full object-cover ring-[3px] ring-[#f5b400]/80" />
              <span className="text-[clamp(26px,2.6vw,38px)] font-extrabold tracking-tight">Shega <span className="text-[#f5b400]">Gebeya</span></span>
            </div>

            <div>
              <span className="inline-flex items-center gap-2.5 rounded-full bg-white/10 pl-2 pr-4 py-1.5 text-[13px] font-medium">
                <svg viewBox="0 0 28 28" className="w-7 h-7 rounded-full overflow-hidden">
                  <rect width="28" height="9.4" fill="#078930" /><rect y="9.4" width="28" height="9.3" fill="#fcdd09" /><rect y="18.7" width="28" height="9.3" fill="#da121a" />
                  <circle cx="14" cy="14" r="5.4" fill="#0f47af" /><circle cx="14" cy="14" r="2" fill="#fcdd09" />
                </svg>
                Ethiopia’s Digital Marketplace
              </span>

              <h1 className="mt-5 text-[clamp(34px,4.1vw,58px)] leading-[1.02] font-extrabold tracking-tight">
                Ethiopia’s digital<br />
                <span className="relative inline-block text-[#f5b400]">
                  marketplace.
                  <svg viewBox="0 0 300 12" className="absolute left-[8%] -bottom-1 w-[80%]" fill="none"><path d="M2 8 C 70 1, 170 1, 298 5" stroke="#f5b400" strokeWidth="3.5" strokeLinecap="round" /></svg>
                </span>
              </h1>
              <p className="mt-4 text-[clamp(16px,1.6vw,22px)] text-white/85">Buy. Download. Done.</p>

              <ul className="mt-6 space-y-3.5">
                {[
                  { icon: Wallet, t: 'Pay from your wallet', s: 'Fast & secure payments' },
                  { icon: Zap, t: 'Track every order', s: 'Know your order status' },
                  { icon: Headphones, t: 'Support on each order', s: 'We’re here to help' }
                ].map(({ icon: Icon, t, s }) => (
                  <li key={t} className="flex items-center gap-4">
                    <span className="w-[52px] h-[52px] rounded-full bg-[#06452a] ring-1 ring-[#f5b400]/40 flex items-center justify-center shrink-0 text-[#f5b400]">
                      <Icon size={22} strokeWidth={2.2} />
                    </span>
                    <span>
                      <span className="block text-[17px] font-bold leading-tight">{t}</span>
                      <span className="block text-[13px] text-white/75 mt-0.5">{s}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-[12px] text-white/70">© Shega Gebeya. All rights reserved.</p>
          </div>
        </div>

        {/* yellow edge */}
        <div
          className="absolute z-10 bg-[#f5b400]"
          style={{ left: 'calc(44% - 14px)', right: 'calc(4.5% + 6px)', top: 'calc(9% - 4px)', bottom: '1.5%', borderRadius: '190px 52px 52px 190px / 150px 52px 52px 150px' }}
        />

        {/* white form card */}
        <div
          className="relative z-20 ml-[44%] mr-[4.5%] mt-14 mb-3 bg-white shadow-[0_30px_80px_-30px_rgba(6,78,45,0.35)] pl-[9%] pr-[7%] py-12 flex flex-col justify-center"
          style={{ borderRadius: '190px 52px 52px 190px / 150px 52px 52px 150px' }}
        >
          <h2 className="text-center text-[clamp(34px,3.7vw,54px)] leading-none font-extrabold tracking-tight text-[#0a4d2c]">
            {mode === 'signin' ? 'Welcome back' : 'Create account'}
          </h2>
          <p className="mt-3 text-center text-[clamp(14px,1.35vw,18px)] text-ink-500">
            {mode === 'signin' ? 'Sign in to continue to your wallet and orders.' : 'It takes less than a minute.'}
          </p>

          <div className="mt-7 grid grid-cols-2 gap-4">
            <button
              onClick={() => { setMode('signin'); setError(null); }}
              className={`h-[54px] rounded-2xl flex items-center justify-center gap-2.5 text-[16px] font-semibold transition ${mode === 'signin' ? 'text-white bg-gradient-to-r from-[#0a6b3a] to-[#12994d] shadow-[0_8px_20px_-6px_rgba(10,107,58,0.6)]' : 'bg-ink-50 border border-ink-900/[0.06] text-ink-700 hover:bg-ink-100'}`}
            >
              <User size={19} /> Sign in
            </button>
            <button
              onClick={() => { setMode('signup'); setError(null); }}
              className={`h-[54px] rounded-2xl flex items-center justify-center gap-2.5 text-[16px] font-semibold transition ${mode === 'signup' ? 'text-white bg-gradient-to-r from-[#0a6b3a] to-[#12994d] shadow-[0_8px_20px_-6px_rgba(10,107,58,0.6)]' : 'bg-ink-50 border border-ink-900/[0.06] text-ink-700 hover:bg-ink-100'}`}
            >
              <UserPlus size={19} /> Sign up
            </button>
          </div>

          <div className="mt-5 space-y-3.5">
            {mode === 'signup' && (
              <div className="relative">
                <User size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
                <input
                  type="text"
                  autoComplete="name"
                  placeholder="Full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-14 pl-12 pr-4 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[16px] placeholder:text-ink-400"
                />
              </div>
            )}
            <div className="relative">
              <Mail size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
              <input
                type="email"
                autoComplete="email"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-14 pl-12 pr-4 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[16px] placeholder:text-ink-400"
              />
            </div>
            <div className="relative">
              <Lock size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                className="w-full h-14 pl-12 pr-12 rounded-2xl bg-white border border-ink-900/10 focus:border-[#0a6b3a] focus:ring-4 focus:ring-[#0a6b3a]/10 outline-none text-[16px] placeholder:text-ink-400"
              />
              <button type="button" onClick={() => setShowPass((v) => !v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-900" aria-label="Show password">
                {showPass ? <Eye size={19} /> : <EyeOff size={19} />}
              </button>
            </div>

            {error && <p className="text-[13px] text-red-600">{error}</p>}

            <button
              disabled={loading}
              onClick={submit}
              className="w-full h-14 rounded-full bg-gradient-to-r from-[#0a7a3c] to-[#16a34a] text-white text-[19px] font-bold flex items-center justify-center gap-2.5 shadow-[0_12px_28px_-8px_rgba(10,122,60,0.7)] hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60"
            >
              {loading ? (mode === 'signup' ? 'Creating account…' : 'Signing in…') : (<>{mode === 'signup' ? 'Create account' : 'Sign in'} <ArrowRight size={20} /></>)}
            </button>
          </div>

          <p className="mt-6 text-center text-[12.5px] text-ink-500">
            By continuing, you agree to Shega Gebeya’s <span className="text-[#0a7a3c] font-semibold">Terms &amp; Privacy Policy</span>.
          </p>
        </div>
      </div>
    </>
  );
}
