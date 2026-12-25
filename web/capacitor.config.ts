import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.farmai.app',
  appName: 'FARM AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true, // allows local dev API testing over http in debug builds
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#15803D',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#15803D',
    },
  },
};

export default config;
