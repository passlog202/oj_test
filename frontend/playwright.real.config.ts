import { defineConfig } from '@playwright/test'

const port = process.env.OJ_E2E_WEB_PORT ?? '4174'
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error('OJ_E2E_WEB_PORT must be a TCP port')
}
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests/e2e-real',
  outputDir: 'test-results/real',
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/real', open: 'never' }]],
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL,
    timezoneId: 'UTC',
    screenshot: 'only-on-failure',
    channel: process.env.OJ_E2E_BROWSER_CHANNEL,
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
})
