import { ArrowLeft, Send, Code2, Heart, ShieldCheck, Globe, Lock, Zap, CreditCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePageMeta } from '@/hooks/usePageMeta';

export default function About() {
  const nav = useNavigate();
  usePageMeta({
    title: 'About MelaSeek | Global Digital Marketplace',
    description: 'MelaSeek is a global digital marketplace for AI products, game top-ups and digital services. Pay your way, shop worldwide.',
    canonical: 'https://melaseek.com/about',
    robots: 'index, follow',
  });

  const diff = [
    { icon: CreditCard, title: 'Pay Your Way', body: 'Buy international products and subscriptions with the payment method you already use. No need for an international payment card.' },
    { icon: Globe, title: 'Global Products, One Marketplace', body: 'Discover international digital products, subscriptions, and more in one convenient place.' },
    { icon: Lock, title: 'Secure & Reliable', body: 'We prioritize transparent transactions, reliable service, and a smooth purchasing experience.' },
    { icon: Zap, title: 'Simple & Convenient', body: 'Browse, order, pay, and track your purchases — all from one platform.' }
  ];

  return (
    <>
    {/* ================= DESKTOP VIEW (>=1024px) ================= */}
    <div className="hidden desk:block">
      <div className="d-page px-6 pb-20 pt-10">
        <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] items-start gap-10">
          {/* Left: brand, tagline, story, mission */}
          <div className="min-w-0">
            <div className="flex items-center gap-4">
              <img src="/melaseek-mark.svg" alt="MelaSeek" className="h-16 w-16 rounded-[18px] bg-surface object-contain shadow-soft" />
              <div>
                <h1 className="d-title">About MelaSeek</h1>
                <p className="mt-1 inline-flex items-center rounded-full bg-accent/10 px-3 py-1 text-[12px] font-semibold text-accent">Version 1.0.0</p>
              </div>
            </div>

            <div className="mt-7 rounded-[20px] border border-accent/20 bg-accent/10 p-6">
              <h2 className="text-[24px] font-bold tracking-tight text-accent">The World Is Yours.</h2>
              <p className="mt-1 text-[16px] font-semibold text-fg">Shop worldwide.</p>
            </div>

            <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-muted">
              <p>MelaSeek is an online marketplace built to make global shopping simple, fast and open to everyone.</p>
              <p>We believe that access to global products and digital services should not depend on where you live or which payment card you hold. That is why we bring international products and subscriptions into one checkout that works for you.</p>
              <p>From premium digital subscriptions to everyday products, we bring global opportunities closer to you, without the complications of paying in foreign currencies.</p>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4">
              <div className="d-card p-5">
                <h3 className="text-[15px] font-semibold text-fg">Our Mission</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">To remove payment barriers and make global products accessible to everyone, everywhere.</p>
              </div>
              <div className="d-card p-5">
                <h3 className="text-[15px] font-semibold text-fg">Our Vision</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">To become the world&apos;s trusted gateway to the global digital marketplace.</p>
              </div>
            </div>
          </div>

          {/* Right: what makes us different, developer card */}
          <div className="min-w-0 space-y-4">
            <div className="d-card p-6">
              <h3 className="text-[17px] font-semibold text-fg">What Makes Us Different?</h3>
              <div className="mt-4 space-y-4">
                {diff.map((d) => (
                  <div key={d.title} className="flex gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent"><d.icon size={18} /></span>
                    <div>
                      <h4 className="text-[14.5px] font-semibold text-fg">{d.title}</h4>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{d.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="d-card p-6">
              <div className="flex items-center gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-accent/10 text-accent"><Code2 size={22} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-muted">Designed &amp; Developed by</p>
                  <h3 className="text-[18px] font-semibold text-fg">Robel</h3>
                </div>
                <a
                  href="https://t.me/Robax7"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-info-solid px-5 text-[14px] font-semibold text-onbrand transition-opacity hover:opacity-90"
                >
                  <Send size={16} /> @Robax7
                </a>
              </div>
            </div>

            <p className="flex items-center gap-1.5 px-1 text-[12px] font-medium text-faint">
              Made with <Heart size={14} className="fill-danger text-danger" /> for the world
            </p>
          </div>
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
        <h1 className="text-[18px] font-bold text-fg">About MelaSeek</h1>
      </div>

      <div className="px-5 pt-8 flex flex-col items-center max-w-md mx-auto">
        
        {/* Logo & Branding */}
        <div className="relative mb-6">
          <div className="absolute inset-0 bg-accent blur-2xl opacity-20 rounded-full" />
          <img src="/melaseek-mark.svg" alt="MelaSeek" className="relative w-28 h-28 object-contain rounded-3xl shadow-lg border-4 border-surface bg-surface" />
        </div>
        
        <h2 className="text-2xl font-extrabold text-fg tracking-tight mb-1">MelaSeek</h2>
        <p className="text-[13px] font-bold text-accent bg-accent/10 px-3 py-1 rounded-full mb-6">Version 1.0.0</p>

        {/* Tagline */}
        <div className="w-full bg-accent/10 border border-accent/20 rounded-2xl p-5 mb-8 text-center shadow-sm">
          <h3 className="text-xl font-extrabold text-accent mb-1">The World Is Yours.</h3>
          <p className="text-[15px] font-bold text-fg">Shop worldwide.</p>
        </div>

        {/* Main Text */}
        <div className="w-full space-y-4 text-[14.5px] text-muted leading-relaxed mb-8">
          <p>
            MelaSeek is an online marketplace built to make global shopping simple, fast and open to everyone.
          </p>
          <p>
            We believe that access to global products and digital services should not depend on where you live or which payment card you hold. That is why we bring international products and subscriptions into one checkout that works for you.
          </p>
          <p>
            From premium digital subscriptions to everyday products, we bring global opportunities closer to you, without the complications of paying in foreign currencies.
          </p>
        </div>

        {/* What Makes Us Different */}
        <div className="w-full bg-surface rounded-[20px] p-6 border border-hairline/[0.07] mb-6">
          <h3 className="font-extrabold text-[17px] text-fg mb-4">What Makes Us Different?</h3>
          
          <div className="space-y-4">
            <div className="flex gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/12 text-accent"><CreditCard size={18} /></span>
              <div>
                <h4 className="font-bold text-[14.5px] text-fg">Pay Your Way</h4>
                <p className="text-[13px] text-muted mt-0.5">Buy international products and subscriptions with the payment method you already use. No need for an international payment card.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/12 text-accent"><Globe size={18} /></span>
              <div>
                <h4 className="font-bold text-[14.5px] text-fg">Global Products, One Marketplace</h4>
                <p className="text-[13px] text-muted mt-0.5">Discover international digital products, subscriptions, and more in one convenient place.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/12 text-accent"><Lock size={18} /></span>
              <div>
                <h4 className="font-bold text-[14.5px] text-fg">Secure & Reliable</h4>
                <p className="text-[13px] text-muted mt-0.5">We prioritize transparent transactions, reliable service, and a smooth purchasing experience.</p>
              </div>
            </div>
            
            <div className="flex gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/12 text-accent"><Zap size={18} /></span>
              <div>
                <h4 className="font-bold text-[14.5px] text-fg">Simple & Convenient</h4>
                <p className="text-[13px] text-muted mt-0.5">Browse, order, pay, and track your purchases — all from one platform.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Mission & Vision */}
        <div className="w-full space-y-4 mb-8">
          <div className="bg-surface rounded-[20px] p-6 border border-hairline/[0.07]">
            <h3 className="font-extrabold text-[17px] text-fg mb-2">Our Mission</h3>
            <p className="text-[14px] text-muted leading-relaxed">
              To remove payment barriers and make global products accessible to everyone, everywhere.
            </p>
          </div>
          
          <div className="bg-surface rounded-[20px] p-6 border border-hairline/[0.07]">
            <h3 className="font-extrabold text-[17px] text-fg mb-2">Our Vision</h3>
            <p className="text-[14px] text-muted leading-relaxed">
              To become the world's trusted gateway to the global digital marketplace.
            </p>
          </div>
        </div>

        {/* Developer Card */}
        <div className="w-full bg-surface rounded-[20px] p-6 border border-hairline/[0.07] mb-6 text-center">
          <div className="w-14 h-14 bg-accent/10 rounded-full flex items-center justify-center mx-auto mb-3">
            <Code2 size={24} className="text-accent" />
          </div>
          <p className="text-[13px] text-muted font-medium mb-1">Designed & Developed by</p>
          <h3 className="text-xl font-extrabold text-fg mb-4">Robel</h3>
          
          <a 
            href="https://t.me/Robax7" 
            target="_blank" 
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 bg-info-solid hover:opacity-90 text-onbrand px-6 py-3 rounded-full font-bold text-[15px] shadow-float transition-transform active:scale-95"
          >
            <Send size={18} /> @Robax7
          </a>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-faint font-medium">
          Made with <Heart size={14} className="text-danger fill-danger" /> for the world
        </div>

      </div>
    </div>
    </>
  );
}
