import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.senkrov.tradefrontier',
  appName: 'Trade Frontier',
  webDir: 'dist',
  server: {
    hostname: 'tf.senkrov.com',
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#121617',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
