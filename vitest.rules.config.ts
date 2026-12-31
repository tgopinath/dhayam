import { defineConfig } from 'vitest/config';

// Firestore rules tests: run with `npm run test:rules` (starts the Firestore emulator; needs Java 11+).
export default defineConfig({
  test: { environment: 'node', include: ['tests/rules/**/*.test.ts'], testTimeout: 30000, hookTimeout: 60000, fileParallelism: false },
});
