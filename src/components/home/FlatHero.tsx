import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { BRAND } from '@/config/brand';

/**
 * Dark-theme landing hero: a calm, flat emerald panel with the MelaSeek mark,
 * live headline text and a gold button. No photo, no 3D, no baked-in text.
 * Light mode keeps the existing hero.
 */
export default function FlatHero({ variant = 'mobile' }: { variant?: 'mobile' | 'desktop' }) {
  if (variant === 'desktop') {
    return (
      <section
        aria-label="MelaSeek"
        className="relative isolate hidden overflow-hidden rounded-[28px] border border-white/[0.08] text-white lg:block"
        style={{ background: 'linear-gradient(135deg, #0E2A20 0%, #143A2B 52%, #0F1A16 100%)' }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -right-24 top-1/2 h-[440px] w-[440px] -translate-y-1/2 rounded-full border border-white/[0.06]" />
          <div className="absolute -right-8 top-1/2 h-[310px] w-[310px] -translate-y-1/2 rounded-full border border-white/[0.06]" />
          <div className="absolute right-16 top-1/2 grid h-[176px] w-[176px] -translate-y-1/2 place-items-center rounded-[40px] border border-white/[0.08] bg-white/[0.04]">
            <img src={BRAND.mark} alt="" className="h-24 w-24 object-contain" />
          </div>
        </div>

        <div className="relative z-10 flex min-h-[clamp(300px,26vw,380px)] flex-col justify-center px-12 py-10 xl:px-14">
          <div className="max-w-[56%]">
            <p className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-white/75">
              Ethiopia&apos;s digital marketplace
            </p>
            <h1 className="mt-4 text-[clamp(32px,3.4vw,50px)] font-extrabold leading-[1.05] tracking-[-0.03em]">
              Everything digital.
              <br />
              <span className="text-[#E8B44C]">Paid in Birr.</span>
            </h1>
            <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-white/65">
              AI tools, game top-ups, subscriptions and seller services — instant delivery,
              paid with Telebirr or CBE.
            </p>
            <div className="mt-6 flex items-center gap-3">
              <Link
                to="/categories"
                className="group inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-[#E8B44C] px-6 text-[14px] font-bold text-[#10261C] transition hover:brightness-105"
              >
                <ShoppingBag size={17} strokeWidth={2.4} />
                Browse marketplace
                <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="MelaSeek" className="mt-4 px-5">
      <div
        className="relative isolate overflow-hidden rounded-[20px] border border-white/[0.08] text-white"
        style={{ background: 'linear-gradient(135deg, #0E2A20 0%, #143A2B 55%, #0F1A16 100%)' }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full border border-white/[0.06]" />
          <div className="absolute -right-2 top-5 grid h-24 w-24 place-items-center rounded-[24px] border border-white/[0.08] bg-white/[0.04]">
            <img src={BRAND.mark} alt="" className="h-14 w-14 object-contain" />
          </div>
        </div>

        <div className="relative z-10 px-5 py-5">
          <p className="text-[11px] font-medium text-white/60">Ethiopia&apos;s digital marketplace</p>
          <h1 className="mt-1.5 max-w-[64%] text-[22px] font-extrabold leading-[1.1] tracking-[-0.03em]">
            Everything digital.
            <br />
            <span className="text-[#E8B44C]">Paid in Birr.</span>
          </h1>
          <Link
            to="/categories"
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#E8B44C] px-4 text-[13px] font-bold text-[#10261C]"
          >
            <ShoppingBag size={15} strokeWidth={2.4} />
            Browse marketplace
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </section>
  );
}
