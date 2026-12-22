import 'dotenv/config';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    // Multi-turn tests make several real HTTP and PostgreSQL round trips.
    testTimeout: process.env.CI ? 15000 : 60000,
  },
});
