import type { CapacitorConfig } from '@capacitor/cli';

// The Android app wraps the same build as the website (dist/), so both stay in step.
// The website on GitHub Pages is unchanged; see .github/workflows/android.yml for the APK.
const config: CapacitorConfig = {
  appId: 'io.github.paytonaliyah01.stacks',
  appName: 'Stacks',
  webDir: 'dist',
  android: {
    backgroundColor: '#f4f1e8',
  },
};

export default config;
