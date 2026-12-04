import { defineConfig } from '@playwright/test';

const site = 'http://127.0.0.1:4187';
export default defineConfig({
  testDir: './test',
  testMatch: '*.browser.js',
  use: {
    baseURL: site,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'npm run dev -- --port 4187 --strictPort',
    url: site,
    env: {
      VITE_SUPABASE_URL: 'https://testmealbooking.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
    },
  },
});
