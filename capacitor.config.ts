import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shega.gebeya',
  appName: 'Shega Gebeya',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
    // The light canvas token (#F6F5F2), so the window never flashes white or
    // dark before the web view paints.
    backgroundColor: '#f6f5f2'
  },
  plugins: {
    // The keyboard resizes the body instead of panning the whole page, which
    // is what the chat layout expects (see ChatRoom + --app-height).
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true
    }
  }
};

export default config;
