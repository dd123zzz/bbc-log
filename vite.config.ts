import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { appShell } from './pwa/build.ts';

export default defineConfig({
  base: '/bbc-log/',
  plugins: [react(), appShell()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
  },
});
