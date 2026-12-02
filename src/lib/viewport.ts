/**
 * Visual-viewport sync.
 *
 * On Android Chrome the layout viewport does not shrink when the keyboard opens
 * unless the page asks for it, which is what produced the white gap and the
 * draggable page in chat. Two things fix it together:
 *
 * - `interactive-widget=resizes-content` in the viewport meta, and
 * - `--app-height`, kept equal to the *visual* viewport on every resize/scroll,
 *   so full-screen layouts (the chat thread) size themselves to what is really
 *   visible instead of guessing with `100vh`.
 *
 * While a route has locked the document (`html.app-locked`, set by the chat
 * thread) the page is forced back to 0,0 if the browser ever pans it. That is
 * what stops the drag-back.
 */
export function initViewportSync() {
  const root = document.documentElement;
  const vv = window.visualViewport;

  const writeHeight = () => {
    const height = vv?.height ?? window.innerHeight;
    root.style.setProperty('--app-height', `${Math.round(height)}px`);
  };

  const keepPinned = () => {
    if (!root.classList.contains('app-locked')) return;
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
  };

  const sync = () => {
    writeHeight();
    keepPinned();
  };

  writeHeight();
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  vv?.addEventListener('resize', sync);
  vv?.addEventListener('scroll', sync);
}
