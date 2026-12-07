import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // Os testes compartilham o mesmo banco descartável.
  workers: 1,
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    {
      command: 'npm run e2e:server -w @browtique/api',
      url: 'http://127.0.0.1:3333/api/health',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -w @browtique/web',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
    },
  ],
});
