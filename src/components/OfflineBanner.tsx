import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

/** Slim offline notice. Appears above content when the connection drops. */
export default function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="fade-in mx-4 mb-3 flex items-center gap-2.5 rounded-tile bg-warn/10 px-3.5 py-2.5 text-warn">
      <WifiOff size={16} className="shrink-0" />
      <p className="text-[12.5px] font-medium leading-snug">
        You are offline. Showing what is already on this device.
      </p>
    </div>
  );
}
