import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { appShell } from './pwa/build.ts';

const base = process.env.BASE_PATH || '/bbc-log/';
if (!base.startsWith('/') || !base.endsWith('/')) {
  throw new Error(`BASE_PATH must start and end with "/" (got "${base}").`);
}

export default defineConfig({
  base,
  plugins: [react(), appShell()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
  },
});
