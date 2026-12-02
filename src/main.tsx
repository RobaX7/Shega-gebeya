import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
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

// Configure native status bar
if (Capacitor.isNativePlatform()) {
  // Draw the webview behind the status bar and nav bar
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});

  // Status bar icons follow the theme: dark icons on the light canvas, light icons on the dark one.
  const syncStatusBar = (theme: 'light' | 'dark') => {
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Light : Style.Dark }).catch(() => {});
  };
  syncStatusBar((document.documentElement.dataset.theme as 'light' | 'dark') || 'light');
  window.addEventListener('sg-theme-change', (e) => {
    syncStatusBar(((e as CustomEvent).detail as 'light' | 'dark') || 'light');
  });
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
