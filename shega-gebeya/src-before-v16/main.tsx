import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import App from './App';
import './index.css';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ToastProvider } from './context/ToastContext';
import ScrollToTop from './components/ScrollToTop';

// Configure native status bar
if (Capacitor.isNativePlatform()) {
  // Draw the webview behind the status bar and nav bar
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  // Make the icons dark (since our header background is light/cream)
  StatusBar.setStyle({ style: Style.Light }).catch(() => {});
}

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  } else {
    // Never let the cache-first PWA worker serve stale Vite modules during development.
    Promise.all([
      navigator.serviceWorker.getRegistrations().then((registrations) =>
        Promise.all(registrations.map((registration) => registration.unregister()))
      ),
      'caches' in window
        ? caches.keys().then((keys) =>
            Promise.all(
              keys
                .filter((key) => key.startsWith('shega-'))
                .map((key) => caches.delete(key))
            )
          )
        : Promise.resolve()
    ]).catch(() => {});
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ScrollToTop />
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
