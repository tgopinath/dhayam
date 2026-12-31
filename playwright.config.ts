import { defineConfig } from '@playwright/test';

// e2e against the Firebase emulators: `npm run test:e2e` (starts Firestore + Auth emulators, the Vite dev
// server with the API mounted, and drives three users in Google Chrome at 360 px).
const PORT = 5181;
const env = {
  VITE_FIREBASE_CONFIG: JSON.stringify({ apiKey: 'demo-key', authDomain: 'demo-dhayam.firebaseapp.com', projectId: 'demo-dhayam', appId: 'demo-app' }),
  VITE_FIREBASE_EMULATORS: '127.0.0.1:9187:8287',
  DHAYAM_DEV_API: '1',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8287',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9187',
  GCLOUD_PROJECT: 'demo-dhayam',
};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: 'chrome', headless: true, viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 },
  webServer: { command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort`, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: false, env, timeout: 60_000 },
});
