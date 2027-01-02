import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Store, Send, Phone, User, CheckCircle, Clock, Loader2, Sparkles, Globe2, Wallet, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { usePageMeta } from '@/hooks/usePageMeta';

const BENEFITS = [
  { icon: Globe2, title: 'Reach buyers worldwide', body: 'Your products sit next to global brands on the MelaSeek catalog.' },
  { icon: Wallet, title: 'Keep 90% of every sale', body: 'A flat 10% platform commission. No monthly fee, no hidden cost.' },
  { icon: ShieldCheck, title: 'Buyer protection built in', body: 'Escrow-backed payments mean fewer disputes and faster trust.' },
  { icon: Clock, title: 'Reviewed within 24 hours', body: 'Send your application and hear back from our team the same day.' }
];

const STEPS = [
  { n: '1', title: 'Submit your application', body: 'Tell us who you are and what you plan to sell.' },
  { n: '2', title: 'Get approved', body: 'Our team checks your details and opens your seller dashboard.' },
  { n: '3', title: 'Upload your products', body: 'Add a cover, a price and your file. We handle delivery.' },
  { n: '4', title: 'Get paid', body: 'Withdraw your balance to Telebirr or your bank account.' }
];

export default function BecomeSeller() {
  const nav = useNavigate();
  const { user, profile } = useAuth();
  usePageMeta({
    title: 'Become a Seller | MelaSeek',
    description: 'Join MelaSeek as a seller and reach buyers worldwide.',
    canonical: 'https://melaseek.com/become-seller',
    robots: 'noindex, follow',
  });
  const { push } = useToast();
  
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [appStatus, setAppStatus] = useState<'none' | 'pending' | 'approved' | 'rejected'>('none');
  
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [phone, setPhone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [plan, setPlan] = useState('');

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase.from('seller_applications').select('*').eq('user_id', user.id).maybeSingle();
      if (data) {
        setAppStatus(data.status as any);
      }
      setLoading(false);
    })();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);

    const { error } = await supabase.from('seller_applications').insert({
      user_id: user.id,
      full_name: fullName,
      phone,
      telegram,
      product_plan: plan
    });

    setSubmitting(false);
    
    if (error) {
      push(error.message, 'error');
      return;
    }
    
    push('Application submitted successfully!', 'success');
    setAppStatus('pending');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <Loader2 className="animate-spin text-accent" size={32} />
      </div>
    );
  }

  const statusCard = (
    <>
      {appStatus === 'pending' && (
        <div className="bg-surface rounded-[20px] p-8 shadow-sm border border-hairline/[0.07] text-center desk:d-card desk:p-10">
          <div className="w-16 h-16 bg-warn/[var(--status-tint)] rounded-full flex items-center justify-center mx-auto mb-4">
            <Clock size={28} className="text-warn" />
          </div>
          <h3 className="text-[18px] font-bold text-fg mb-2">Application Pending</h3>
          <p className="text-[14px] text-muted">Your application is currently being reviewed by our team. We will notify you soon!</p>
        </div>
      )}

      {appStatus === 'rejected' && (
        <div className="bg-danger/[var(--status-tint)] rounded-[20px] p-6 ring-1 ring-danger/[var(--status-ring)] mb-6 text-center">
          <h3 className="text-[16px] font-bold text-danger mb-1">Application Rejected</h3>
          <p className="text-[13px] text-danger">Unfortunately, your application was not approved at this time.</p>
        </div>
      )}

      {appStatus === 'approved' && (
        <div className="bg-accent/10 rounded-[20px] p-8 shadow-sm border border-accent/20 text-center desk:d-card desk:p-10">
          <div className="w-16 h-16 bg-surface rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm">
            <CheckCircle size={32} className="text-accent" />
          </div>
          <h3 className="text-[20px] font-extrabold text-fg mb-2">You are a Seller!</h3>
          <p className="text-[14px] text-accent font-medium mb-6">Welcome to the MelaSeek Seller network.</p>
          <button onClick={() => nav('/seller/dashboard')} className="w-full bg-solid text-onbrand py-4 rounded-xl font-bold shadow-lg">
            Go to Seller Dashboard
          </button>
        </div>
      )}

      {(appStatus === 'none' || appStatus === 'rejected') && (
        <form onSubmit={handleSubmit} className="bg-surface rounded-[20px] p-6 shadow-sm border border-hairline/[0.07] space-y-4 desk:d-card desk:space-y-5 desk:p-7">
          <div>
            <h3 className="text-[18px] font-semibold tracking-tight text-fg">Seller application</h3>
            <p className="mt-1 text-[13.5px] text-muted">Fields marked with a word are required.</p>
          </div>

          <div>
            <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Full Name</label>
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" size={18} />
              <input required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your real name" className="w-full pl-11 pr-4 py-3.5 bg-surface2 border border-hairline/10 rounded-xl outline-none focus:border-accent focus:bg-surface transition-all text-[15px] text-fg" />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Phone Number</label>
            <div className="relative">
              <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" size={18} />
              <input required value={phone} onChange={e => setPhone(e.target.value)} placeholder="09..." className="w-full pl-11 pr-4 py-3.5 bg-surface2 border border-hairline/10 rounded-xl outline-none focus:border-accent focus:bg-surface transition-all text-[15px] text-fg" />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Telegram Username</label>
            <div className="relative">
              <Send className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" size={18} />
              <input value={telegram} onChange={e => setTelegram(e.target.value)} placeholder="@username" className="w-full pl-11 pr-4 py-3.5 bg-surface2 border border-hairline/10 rounded-xl outline-none focus:border-accent focus:bg-surface transition-all text-[15px] text-fg" />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">What do you plan to sell?</label>
            <textarea required value={plan} onChange={e => setPlan(e.target.value)} placeholder="e.g. PDF Courses, E-books, Design Assets..." rows={3} className="w-full p-4 bg-surface2 border border-hairline/10 rounded-xl outline-none focus:border-accent focus:bg-surface transition-all text-[15px] text-fg resize-none"></textarea>
          </div>

          <div className="bg-accent/10 p-4 rounded-xl flex items-start gap-3 mt-2">
            <Sparkles size={18} className="text-accent shrink-0 mt-0.5" />
            <p className="text-[12px] text-fg font-medium leading-relaxed">
              By applying, you agree to our 10% platform commission on all sales. Payouts are processed manually to your Telebirr or Bank account.
            </p>
          </div>

          <button disabled={submitting} type="submit" className="w-full bg-solid hover:opacity-90 text-onbrand py-4 rounded-xl font-bold text-[16px] shadow-float transition-all mt-4 disabled:opacity-60 flex items-center justify-center gap-2 desk:rounded-full">
            {submitting ? <Loader2 className="animate-spin" size={20} /> : 'Submit Application'}
          </button>
        </form>
      )}
    </>
  );

  return (
    <>
    {/* ================= DESKTOP VIEW (>=1024px) ================= */}
    <div className="hidden desk:block">
      <div className="mx-auto w-full max-w-[1100px] px-6 pb-20 pt-10">
        <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-10">
          {/* Left: heading, benefits, steps */}
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1 text-[13px] font-semibold text-accent">
              <Store size={14} /> Seller program
            </span>
            <h1 className="mt-4 text-[40px] font-bold leading-[1.08] tracking-[-0.035em] text-fg">
              Sell on MelaSeek
            </h1>
            <p className="mt-3 max-w-[520px] text-[16px] leading-relaxed text-muted">
              Join a global digital marketplace. Upload courses, books, software and files to start earning today.
            </p>

            <h2 className="mt-9 text-[22px] font-semibold tracking-tight text-fg">Why sell here</h2>
            <div className="mt-4 grid grid-cols-2 gap-4">
              {BENEFITS.map((b) => (
                <div key={b.title} className="d-card p-5">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-accent/10 text-accent">
                    <b.icon size={19} />
                  </span>
                  <h3 className="mt-3 text-[15px] font-semibold text-fg">{b.title}</h3>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{b.body}</p>
                </div>
              ))}
            </div>

            <h2 className="mt-9 text-[22px] font-semibold tracking-tight text-fg">How it works</h2>
            <ol className="mt-4 space-y-3">
              {STEPS.map((s) => (
                <li key={s.n} className="d-card flex items-start gap-4 p-4">
                  <span className="tnum grid h-9 w-9 shrink-0 place-items-center rounded-full bg-solid text-[15px] font-bold text-onbrand">{s.n}</span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-fg">{s.title}</p>
                    <p className="mt-0.5 text-[13.5px] text-muted">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Right: form card */}
          <div className="sticky top-[104px]">{statusCard}</div>
        </div>
      </div>
    </div>

    {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
    <div className="desk:hidden min-h-screen bg-canvas nav-space">
      {/* Header */}
      <div className="bg-surface px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm">
        <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95 transition">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-fg">Become a Seller</h1>
      </div>

      <div className="px-5 pt-8 max-w-md mx-auto">
        
        {/* Header Graphic */}
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-20 h-20 bg-solid rounded-[20px] flex items-center justify-center shadow-float mb-4">
            <Store size={36} className="text-onbrand" />
          </div>
          <h2 className="text-[24px] font-extrabold text-fg mb-2">Sell on MelaSeek</h2>
          <p className="text-[14px] text-muted leading-relaxed">
            Join a global digital marketplace. Upload courses, books, and files to start earning today.
          </p>
        </div>

        {statusCard}

      </div>
    </div>
    </>
  );
}
