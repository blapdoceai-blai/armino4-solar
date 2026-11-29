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
});
