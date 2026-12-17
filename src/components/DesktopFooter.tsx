import { Link, useNavigate } from 'react-router-dom';
import { Send } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { requireLogin } from '@/lib/requireLogin';
import { openSupportChat } from '@/lib/support';
import { useDesktopLang } from '@/lib/desktopLang';

/** Desktop-only storefront footer. Links point to real pages in the app. */
export default function DesktopFooter() {
  const { t } = useDesktopLang();
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();

  const support = async () => {
    if (!user) { requireLogin(); return; }
    try {
      await openSupportChat(nav);
    } catch (err: any) {
      push(err?.message || 'Support chat is not available right now.', 'error');
    }
  };

  const shopLinks = [
    { label: t('footerShopAll'), to: '/search' },
    { label: t('footerNewArrivals'), to: '/' },
    { label: t('footerCategories'), to: '/categories' },
    { label: t('footerHotDeals'), to: '/hot-deals' }
  ];

  const accountLinks = [
    { label: t('footerOrders'), to: '/orders' },
    { label: t('footerWallet'), to: '/wallet' },
    { label: t('footerSaved'), to: '/favorites' },
    { label: t('footerDeals'), to: '/deals' }
  ];

  const resourceLinks = [
    { label: t('footerAbout'), to: '/about' },
    { label: t('footerTerms'), to: '/terms' },
    { label: t('footerPrivacy'), to: '/privacy' }
  ];

  const linkCls = 'text-[13px] text-muted transition-colors hover:text-fg';

  return (
    <footer className="mt-20 border-t border-hairline/[0.07] pt-12">
      <div className="grid grid-cols-[1.5fr_1fr_1fr_1fr_1.1fr] gap-10">
        <div>
          <Link to="/" className="flex items-center gap-2.5" aria-label="Shega Gebeya home">
            <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-onink ring-1 ring-inset ring-hairline/10">
              <img src="/logo-v2.png" alt="" className="h-full w-full object-contain" />
            </span>
            <span className="text-[17px] font-bold tracking-tight text-fg">Shega Gebeya</span>
          </Link>
          <p className="mt-3 max-w-[30ch] text-[13px] leading-relaxed text-muted">{t('footerTagline')}</p>

          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">{t('footerPayments')}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-hairline/[0.1] bg-surface px-3 py-1.5 text-[11.5px] font-bold tracking-tight text-fg">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" /> telebirr
            </span>
            <span className="rounded-lg border border-hairline/[0.1] bg-surface px-3 py-1.5 text-[11.5px] font-bold tracking-tight text-fg">CBE</span>
            <span className="rounded-lg border border-hairline/[0.1] bg-surface px-3 py-1.5 text-[11.5px] font-bold tracking-tight text-fg">Shega wallet</span>
          </div>
        </div>

        <FooterCol title={t('footerShop')}>
          {shopLinks.map((l) => <Link key={l.label} to={l.to} className={linkCls}>{l.label}</Link>)}
        </FooterCol>

        <FooterCol title={t('footerAccount')}>
          {accountLinks.map((l) => <Link key={l.label} to={l.to} className={linkCls}>{l.label}</Link>)}
        </FooterCol>

        <FooterCol title={t('footerResources')}>
          {resourceLinks.map((l) => <Link key={l.label} to={l.to} className={linkCls}>{l.label}</Link>)}
        </FooterCol>

        <FooterCol title={t('footerContact')}>
          <button type="button" onClick={support} className={`${linkCls} text-left`}>{t('footerSupportChat')}</button>
          <a href="https://t.me/Shegagebeyasupport" target="_blank" rel="noreferrer" className={`${linkCls} inline-flex items-center gap-1.5`}>
            <Send size={12} /> Telegram
          </a>
          <Link to="/about" className={linkCls}>{t('footerHelp')}</Link>
        </FooterCol>
      </div>

      <div className="mt-10 flex items-center justify-between border-t border-hairline/[0.07] pb-10 pt-6 text-[12px] text-faint">
        <p>© {new Date().getFullYear()} Shega Gebeya. {t('footerRights')}</p>
        <div className="flex items-center gap-5">
          <Link to="/about" className="transition-colors hover:text-fg">{t('footerAbout')}</Link>
          <Link to="/terms" className="transition-colors hover:text-fg">{t('footerTerms')}</Link>
          <Link to="/privacy" className="transition-colors hover:text-fg">{t('footerPrivacy')}</Link>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">{title}</p>
      <div className="mt-4 flex flex-col items-start gap-3">{children}</div>
    </div>
  );
}
