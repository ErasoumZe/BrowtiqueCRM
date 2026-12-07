import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Cada arquivo sobe o próprio PGlite (pesado em memória): limites folgados e no máximo 4 ao mesmo tempo.
  test: { testTimeout: 60_000, hookTimeout: 60_000, maxWorkers: 4 },
});
