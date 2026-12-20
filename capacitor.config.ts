import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.melaseek.app',
  appName: 'Shega Gebeya',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
    // The light canvas token (#F6F5F2), so the window never flashes white or
    // dark before the web view paints.
    backgroundColor: '#f6f5f2'
  },
  ios: {
    backgroundColor: '#f6f5f2',
    // The page never rubber-bands: only the inner #app-scroll box scrolls.
    scrollEnabled: false
  },
  plugins: {
    // The keyboard resizes the web view natively instead of panning the page.
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true
    },
    // In-app (local) notifications use the same white icon and brand color as push.
    LocalNotifications: {
      smallIcon: 'ic_notification',
      iconColor: '#2FBF71'
    },
    // The splash stays up until the first screen is painted, then fades out.
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: '#F6F5F2',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      fadeOutDuration: 220
    }
  }
};

export default config;
