import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import App from './App';
import './index.css';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ScrollToTop from './components/ScrollToTop';
import { initTheme } from './lib/theme';
import { initViewportSync } from './lib/viewport';

// Paint the saved theme before the first render.
initTheme();

// Keep --app-height equal to the visible area (keyboard-aware full-screen
// layouts, see the chat thread).
initViewportSync();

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
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ScrollToTop />
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
