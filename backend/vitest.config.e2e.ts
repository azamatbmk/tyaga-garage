import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    env: { NODE_ENV: 'test', GARAGE_PERSIST: '0' },
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
