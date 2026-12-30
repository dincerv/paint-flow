import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // The stores know the app by this id. It can no longer change once the first build has been uploaded.
  appId: 'com.dincerv.paintflow',
  appName: 'Paint Flow',
  webDir: 'dist',
  // Behind the page while it loads: the colour of the page itself (see index.html).
  backgroundColor: '#f3e9d9',
  // The picture reaches behind the notch and the system bars, the buttons keep clear of them (see index.html).
  // LIGHT = a light background, so the clock and battery are dark.
  plugins: { SystemBars: { initialViewportFitValueHint: 'cover', style: 'LIGHT' } },
};

export default config;
