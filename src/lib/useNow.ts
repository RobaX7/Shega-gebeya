import { useEffect, useState } from 'react';

/**
 * A clock that re-renders the screen on a timer, so relative labels such as
 * "Seen 4 min ago" keep moving instead of freezing at the moment they painted.
 * It also refreshes the instant the app comes back to the foreground, since a
 * phone that was asleep for ten minutes must not show a stale "just now".
 */
export default function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);

  return now;
}
