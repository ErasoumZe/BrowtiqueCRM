import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Subir o PGlite em vários arquivos ao mesmo tempo é pesado: os limites são folgados.
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
});
