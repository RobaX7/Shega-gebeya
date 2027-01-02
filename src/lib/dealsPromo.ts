import { useEffect, useState } from 'react';

/** One-time "New" badge on the Deals button, until the user opens Deals. */
const KEY = 'melaseek_deals_offer_seen_v1';
const EVENT = 'deals-promo-seen';

export function dealsPromoSeen(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; }
}

export function markDealsPromoSeen(): void {
  try {
    if (localStorage.getItem(KEY) === '1') return;
    localStorage.setItem(KEY, '1');
  } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* ignore */ }
}

export function useDealsPromo(): boolean {
  const [seen, setSeen] = useState<boolean>(dealsPromoSeen);
  useEffect(() => {
    const refresh = () => setSeen(dealsPromoSeen());
    window.addEventListener(EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return seen;
}
