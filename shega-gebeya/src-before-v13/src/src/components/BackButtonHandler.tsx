import { useEffect } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useLocation, useNavigate } from 'react-router-dom';

export default function BackButtonHandler() {
  const location = useLocation();
  const nav = useNavigate();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      // If we are on a root page, close the app. Otherwise, go back.
      const isRoot = ['/', '/categories', '/cart', '/my-products', '/profile', '/login'].includes(location.pathname);
      
      if (isRoot || !canGoBack) {
        CapacitorApp.exitApp();
      } else {
        window.history.back();
      }
    });

    return () => {
      listener.then(l => l.remove());
    };
  }, [location]);

  return null;
}
