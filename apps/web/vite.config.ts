/// <reference types="vitest" />
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Use the engine source directly so the app and the tests share one module.
      '@armino4/solar-engine': fileURLToPath(new URL('../../packages/solar-engine/src/index.ts', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      treeshake: {
        // Supplier price lists build their entries with helper calls, which Rollup keeps unless told the
        // files have no side effects. The website loads prices from the database after sign-in instead
        // (Billy 2026-12-02), so these files must not ship in the public bundle.
        moduleSideEffects: (id) => !/solar-engine\/src\/catalog\/(offers|onesolar|supplier-lists)-/.test(id),
      },
    },
  },
  test: {
    setupFiles: ['./test/setup-prices.ts'],
  },
});
