import { defineConfig } from '@playwright/test';
import base from './playwright.config';
export default defineConfig({ ...base, outputDir: 'test-results/packaged', metadata: { packaged: true }, reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/packaged' }]] });
