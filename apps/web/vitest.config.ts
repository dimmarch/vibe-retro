import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // @react-three/* have no `exports` map: prefer their ESM builds, otherwise the CJS builds pull in a second copy of three.
  resolve: { mainFields: ['module', 'main'] },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
});
