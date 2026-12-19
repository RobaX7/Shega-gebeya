/**
 * The app scrolls inside one container (`#app-scroll`), not the document.
 *
 * html and body are locked to the viewport, so the browser can never pan the
 * whole page and show the rubber-band gap over the header and the bottom bar.
 * Everything that used to read `window.scrollY` or call `window.scrollTo`
 * goes through this helper instead.
 */
export const SCROLLER_ID = 'app-scroll';

/** The scroll container, or window as a safe fallback (never null). */
export function getScroller(): HTMLElement | Window {
  return document.getElementById(SCROLLER_ID) ?? window;
}

/** Current vertical scroll offset of the app scroller. */
export function getScrollTop(): number {
  const el = document.getElementById(SCROLLER_ID);
  return el ? el.scrollTop : window.scrollY;
}

/** Jump the app back to the top of the page. */
export function scrollToTop(behavior: ScrollBehavior = 'auto') {
  const el = document.getElementById(SCROLLER_ID);
  if (el) {
    if (behavior === 'auto') el.scrollTop = 0;
    else el.scrollTo({ top: 0, behavior });
    return;
  }
  window.scrollTo({ top: 0, behavior });
}
