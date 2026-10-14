import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@palle/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  build: { chunkSizeWarningLimit: 800 },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // I test di moduli lunghi (digitano molti campi) superano i 5 s predefiniti quando i file girano in parallelo.
    testTimeout: 20_000,
    // Fuso diverso da Roma: ogni data mostrata o inviata deve passare da Europe/Rome, mai dall'orologio del computer.
    env: { TZ: 'America/New_York' },
  },
});
