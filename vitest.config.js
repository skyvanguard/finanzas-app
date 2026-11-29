import { defineConfig } from 'vitest/config';

// Config separada de vite.config.js para no cargar el plugin PWA en los tests.
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/**/*.test.js', 'src/test/**'],
      reporter: ['text', 'lcov'],
    },
  },
});
