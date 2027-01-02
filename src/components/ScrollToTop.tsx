import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { scrollToTop } from '@/lib/scroll';
import { readScroll, restoreScroll, isReload } from '@/lib/keep';

/**
 * A new screen starts at the top. Going back, or coming back after a reload,
 * puts the reader where they were instead.
 */
export default function ScrollToTop() {
  const location = useLocation();
  const navType = useNavigationType();

  useEffect(() => {
    const key = `${location.pathname}${location.search}`;
    const goingBack = navType === 'POP' || isReload();
    const saved = goingBack ? readScroll(key) : null;
    if (saved == null || saved === 0) {
      scrollToTop();
      return;
    }
    // Two frames: the screen must be laid out before the offset is applied.
    requestAnimationFrame(() => requestAnimationFrame(() => restoreScroll(saved)));
  }, [location.key, location.pathname, location.search, navType]);

  return null;
}
