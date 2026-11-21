import { useEffect, useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, X, ArrowUpCircle, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { APP_VERSION, compareVersions } from '@/lib/version';

const SOFT_DISMISS_KEY = 'shega_update_banner_dismissed';

interface Config {
  minimum_version: string;
  latest_version: string;
  update_url: string | null;
  update_message: string | null;
}

type State = 'checking' | 'ok' | 'soft' | 'force';

export default function VersionGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<State>('checking');
  const [config, setConfig] = useState<Config | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Skip gate on admin pages so you can always get in to fix things
  const skipGate = location.pathname.startsWith('/admin');

  useEffect(() => {
    if (skipGate) {
      setState('ok');
      return;
    }

    (async () => {
      try {
        const { data, error } = await supabase
          .from('app_config')
          .select('*')
          .eq('id', 'main')
          .maybeSingle();

        if (error || !data) {
          setState('ok');
          return;
        }

        const cfg: Config = {
          minimum_version: data.minimum_version || '0.0.0',
          latest_version: data.latest_version || APP_VERSION,
          update_url: data.update_url,
          update_message: data.update_message
        };
        setConfig(cfg);

        // Read dismiss flag for soft banner
        try {
          setBannerDismissed(
            localStorage.getItem(SOFT_DISMISS_KEY) === cfg.latest_version
          );
        } catch {}

        // Force update?
        if (compareVersions(APP_VERSION, cfg.minimum_version) < 0) {
          setState('force');
          return;
        }

        // Soft update?
        if (compareVersions(APP_VERSION, cfg.latest_version) < 0) {
          setState('soft');
          return;
        }

        setState('ok');
      } catch {
        // Network failure → never block the user
        setState('ok');
      }
    })();
  }, [skipGate]);

  const openUpdate = () => {
    const url =
      config?.update_url || 'https://t.me/Shegagebeyasupport';
    window.open(url, '_blank');
  };

  const dismissSoft = () => {
    if (!config) return;
    try {
      localStorage.setItem(SOFT_DISMISS_KEY, config.latest_version);
    } catch {}
    setBannerDismissed(true);
  };

  // While checking → show children anyway (never block on the check itself)
  if (state === 'checking' || state === 'ok') {
    return <>{children}</>;
  }

  // Force update → full-screen block
  if (state === 'force') {
    return (
      <div className="fixed inset-0 z-[999] bg-white flex flex-col safe-top safe-bottom">
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-20 h-20 rounded-3xl bg-brand-500 flex items-center justify-center shadow-float">
            <ArrowUpCircle size={38} className="text-white" strokeWidth={2} />
          </div>

          <h1 className="mt-6 text-[22px] font-bold tracking-tight">
            Update required
          </h1>

          <p className="mt-3 text-[14px] text-ink-600 leading-relaxed max-w-[300px]">
            {config?.update_message ||
              'A newer version of Shega Gebeya is available. Please update to continue.'}
          </p>

          <div className="mt-4 flex items-center gap-2 text-[11px] text-ink-500">
            <span className="px-2 py-1 rounded-full bg-ink-900/5 font-mono">
              you: v{APP_VERSION}
            </span>
            <span>→</span>
            <span className="px-2 py-1 rounded-full bg-brand-50 text-brand-700 font-mono font-semibold">
              new: v{config?.latest_version}
            </span>
          </div>

          <button
            onClick={openUpdate}
            className="mt-8 w-full max-w-[300px] h-14 rounded-2xl bg-brand-600 text-white font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition shadow-float"
          >
            <Download size={18} />
            Update now
          </button>

          <p className="mt-6 text-[11px] text-ink-400 max-w-[280px]">
            After installing the new APK, the app will resume normally.
          </p>
        </div>

        <div className="pb-6 text-center text-[10px] text-ink-300">
          Shega Gebeya · v{APP_VERSION}
        </div>
      </div>
    );
  }

  // Soft update → banner at top, app still usable
  if (state === 'soft' && !bannerDismissed) {
    return (
      <>
        <div className="fixed top-0 left-0 right-0 z-[100] safe-top px-3 pt-3">
          <div className="mx-auto max-w-md bg-brand-600 text-white rounded-2xl shadow-float p-3 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-bold leading-snug">
                Update available
              </p>
              <p className="text-[11px] text-white/80 mt-0.5">
                v{config?.latest_version} is ready. Tap to install.
              </p>
            </div>
            <button
              onClick={openUpdate}
              className="h-9 px-3 rounded-xl bg-white text-brand-700 text-[12px] font-bold shrink-0 active:scale-95 transition"
            >
              Update
            </button>
            <button
              onClick={dismissSoft}
              className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0 active:scale-90 transition"
              aria-label="Dismiss"
            >
              <X size={12} />
            </button>
          </div>
        </div>
        {children}
      </>
    );
  }

  return <>{children}</>;
}
