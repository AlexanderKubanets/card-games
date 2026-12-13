import { defineConfig, devices } from '@playwright/test'

const port = process.env.E2E_PORT ?? '4173'
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { baseURL },
  webServer: {
    command: 'node --experimental-transform-types --disable-warning=ExperimentalWarning e2e/fixture-server.ts',
    env: { E2E_PORT: port },
    url: `${baseURL}/api/health`,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'] } },
  ],
})
