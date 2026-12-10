import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'tests/e2e', testMatch: 'dashboard.spec.ts', workers: 1, fullyParallel: false, timeout: 60000, expect: { timeout: 10000 }, reporter: [['list'], ['html', { open: 'never' }]], outputDir: 'test-results/development', use: { trace: 'retain-on-failure' } });
