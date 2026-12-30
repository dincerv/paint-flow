import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative asset paths so the build also works inside Capacitor (M4)
  server: { host: true, port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: { include: ['src/**/*.test.ts', 'tools/**/*.test.ts'], environment: 'node' },
});
