import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative asset paths so the build also works inside the phone app
  // The phone projects hold a copy of the build: not something to watch or to scan for dependencies.
  server: { host: true, port: 5173, watch: { ignored: ['**/android/**', '**/ios/**'] } },
  optimizeDeps: { entries: ['index.html'] },
  build: { target: ['es2022', 'safari16'] /* the oldest iPhone the app runs on */, chunkSizeWarningLimit: 2000 },
  test: { include: ['src/**/*.test.ts', 'tools/**/*.test.ts'], environment: 'node' },
});
