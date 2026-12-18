import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  use: { channel: process.env.PW_CHANNEL || undefined },
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5191 --strictPort',
      url: 'http://127.0.0.1:5191',
    },
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4191 --strictPort',
      url: 'http://127.0.0.1:4191',
    },
  ],
})
