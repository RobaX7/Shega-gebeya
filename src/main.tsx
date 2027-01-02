import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Keyboard } from '@capacitor/keyboard';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import App from './App';
import './index.css';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ScrollToTop from './components/ScrollToTop';
import ErrorBoundary from './components/ErrorBoundary';
import { initTheme } from './lib/theme';
import { initViewportSync } from './lib/viewport';
import { installScrollMemory } from './lib/keep';
import { installBootLog } from './lib/bootLog';
import { readStoredUser } from './lib/authBoot';
import { preloadDeviceCache, setCacheUid } from './lib/chatCache';

// Tells a real page load apart from a screen mount in the console.
installBootLog();

// Paint the saved theme before the first render.
initTheme();

// Keep --app-height equal to the visible area (keyboard-aware full-screen
// layouts, see the chat thread).
initViewportSync();

// Same screen, same place after a reload or a return from another app.
installScrollMemory();

declare global {
  interface Window {
    SGAndroidTheme?: { setTheme: (theme: 'light' | 'dark') => void };
  }
}

// Configure native system bars
if (Capacitor.isNativePlatform()) {
  // Draw the webview behind the status bar and the bottom navigation bar.
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});

  // In Capacitor, Style.Dark means light icons (for a dark background) and
  // Style.Light means dark icons (for a light background).
  // The native bridge also colours the bottom navigation bar icons.
  const syncStatusBar = (theme: 'light' | 'dark') => {
    window.SGAndroidTheme?.setTheme(theme);
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
  };
  const readTheme = (): 'light' | 'dark' =>
    (document.documentElement.dataset.theme as 'light' | 'dark') || 'light';
  syncStatusBar(readTheme());
  window.addEventListener('sg-theme-change', (e) => {
    syncStatusBar(((e as CustomEvent).detail as 'light' | 'dark') || 'light');
  });
  // Re-apply after the app returns to the foreground.
  CapApp.addListener('resume', () => syncStatusBar(readTheme())).catch(() => {});

  // No browser right-click / long-press menu inside the app.
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // Bring the focused field into view when the native keyboard opens. The chat
  // thread owns its own scrolling, so it is left alone.
  Keyboard.addListener('keyboardDidShow', () => {
    if (document.documentElement.classList.contains('app-locked')) return;
    const el = document.activeElement as HTMLElement | null;
    if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }).catch(() => {});

  // Keep the splash until the first screen has painted, then fade it out.
  const hideSplash = () => { SplashScreen.hide({ fadeOutDuration: 220 }).catch(() => {}); };
  requestAnimationFrame(() => requestAnimationFrame(hideSplash));
  setTimeout(hideSplash, 3000);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // A new build is fetched while the app is open, and takes over on the
        // next cold start. The page is never reloaded under the person.
        const check = () => {
          if (document.visibilityState === 'visible') void reg.update();
        };
        document.addEventListener('visibilitychange', check);
      })
      .catch(() => {});
  });
}

/**
 * The device cache is read once, before the first render, so the chat, its
 * messages and its deals paint on the first frame. The wait is capped at
 * 600 ms inside preloadDeviceCache(); the page is never reloaded.
 */
function renderApp() {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <ScrollToTop />
        <ToastProvider>
          <ErrorBoundary>
            <AuthProvider>
              <App />
            </AuthProvider>
          </ErrorBoundary>
        </ToastProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
}

const bootUser = readStoredUser();
if (bootUser) setCacheUid(bootUser.id);

preloadDeviceCache()
  .catch(() => undefined)
  .finally(renderApp);
