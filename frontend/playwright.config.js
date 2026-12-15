import { defineConfig, devices } from '@playwright/test'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const channel = process.env.PW_CHANNEL ?? 'chrome'
const venvPython =
  process.platform === 'win32'
    ? fileURLToPath(new URL('../.venv/Scripts/python.exe', import.meta.url))
    : fileURLToPath(new URL('../.venv/bin/python', import.meta.url))
const python =
  process.env.MOCK_API_PYTHON ??
  (fs.existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3')

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(channel ? { channel } : {}),
  },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: '../backend',
      url: 'http://127.0.0.1:8000/api/v1/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      cwd: '.',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
