/// <reference types="@capacitor/background-runner" />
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
    // Checks the weather four times a day while the app is closed (src/background.ts)
    BackgroundRunner: {
      label: 'com.farmai.app.weather',
      src: 'weather-check.js',
      event: 'checkWeather',
      repeat: true,
      interval: 360,
      autoStart: true,
    },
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
