import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the build works from any subfolder.
  base: './',
  // No single-page fallback: a missing asset must be a real 404, so its placeholder is used.
  appType: 'mpa',
  server: { open: '/crawler.html' },
  build: {
    rollupOptions: { input: 'crawler.html' },
    // Phaser alone is over the default 500 kB warning.
    chunkSizeWarningLimit: 2000,
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000, silent: false },
});
